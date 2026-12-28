"""Offline Mandarin transcript-constrained segmentation on 10 ms frames."""
import json
import sys
import wave
from pathlib import Path

import numpy as np
import sherpa_onnx
from scipy.signal import resample_poly

here = Path(__file__).resolve().parent
sounds = {c: k.rstrip("12345") for k, chars in
          json.loads((here / "readings.json").read_text()).items() for c in chars}


def match(words, result):
    """Monotone edit alignment to SenseVoice spikes. Unheard syllables have no anchor."""
    tokens = [(c, round(t * 100)) for token, t in zip(result.tokens, result.timestamps)
              for c in token if c in sounds]
    n, m = len(words), len(tokens)
    cost = np.zeros((n + 1, m + 1))
    cost[:, 0] = np.arange(n + 1)
    cost[0, :] = np.arange(m + 1)
    back = {}
    for i, w in enumerate(words, 1):
        for j, (c, _) in enumerate(tokens, 1):
            diff = 0 if c == w['char'] else .2 if sounds[c] == w['pinyin'].rstrip('12345') else 1.35
            cost[i, j], step = min((cost[i-1, j-1]+diff, 0),
                                   (cost[i-1, j]+1, 1), (cost[i, j-1]+1, 2))
            back[i, j] = step, diff
    anchors = [None] * n
    flags = [[] for _ in words]
    i, j = n, m
    while i or j:
        step, diff = back.get((i, j), (1 if i else 2, 0))
        if step == 0:
            anchors[i-1] = tokens[j-1][1]
            if diff > 1:
                flags[i-1].append('ASR:' + tokens[j-1][0])
        elif step == 1:
            flags[i-1].append('no ASR anchor')
        else:
            flags[max(i-1, 0)].append('extra:' + tokens[j-1][0])
        i -= step != 2
        j -= step != 1
    return anchors, flags


def segment(pcm, words, result):
    anchors, flags = match(words, result)
    frames = np.pad(pcm, (0, -len(pcm) % 240)).reshape(-1, 240)
    db = 10*np.log10(np.mean(frames**2, axis=1) + 1e-10)
    if db.max() < -55:
        raise ValueError("Silent take")
    # Discard the noise floor and breaths. Keep short unvoiced closures in the
    # search domain, but require a word boundary at each long silence if feasible.
    core = db > max(-48, db.max()-21)
    nearby = np.convolve(core.astype(int), np.ones(11), mode='same') > 0
    quiet = (db < max(-55, db.max()-34)) | ~nearby
    active = np.flatnonzero(~quiet)
    cuts = np.where(np.diff(active) >= 9)[0]
    gaps = list(zip(active[cuts]+1, active[cuts+1]))
    keep = np.arange(active[0], active[-1]+1)
    for a, b in gaps:
        keep = keep[(keep < a) | (keep >= b)]
    starts, ends = keep, keep+1
    # Transition evidence: local energy trough or spectral discontinuity.
    spec = np.abs(np.fft.rfft(frames*np.hanning(240)))[:, :100]
    spec /= np.linalg.norm(spec, axis=1, keepdims=True)+1e-8
    flux = 1-(spec[1:]*spec[:-1]).sum(axis=1)
    valley = np.maximum(0, (np.maximum(db[:-1], db[1:]) - db.max()) / -20)
    boundary = np.r_[0, 1.4*flux + 1.2*np.minimum(valley, 1.4), 0]
    n, size = len(words), len(keep)
    if size < 2*n:
        raise ValueError("Too little speech for transcript")
    # Semi-Markov Viterbi, cumulative cost for consuming exactly k frames.
    # Compare every candidate interval to its own ASR anchor and acoustic evidence.
    jumps = np.r_[0, np.diff(keep)-1, 0]
    crossed = np.cumsum(jumps > 0)
    dp = np.full(size+1, np.inf)
    dp[0] = 0
    trace = []
    stop = np.arange(1, size+1)[:, None]
    length = np.arange(2, min(130, size)+1)[None, :]
    begin = stop-length
    valid = begin >= 0
    begin = begin.clip(min=0)
    left, right = starts[begin], ends[stop-1]
    for i, (word, anchor) in enumerate(zip(words, anchors)):
        suffix = word['pinyin'] == 'r'
        minimum = 2 if suffix else 7
        ideal = 4 if suffix else 23 if word['pause'] else 15
        dur = 1.1*np.log(length/ideal)**2 + .8*np.maximum(0, minimum-length)**2
        score = dp[begin] + dur + 14*(crossed[stop-1]-crossed[begin])
        if anchor is not None:
            # CTC spikes can lead the voiced nucleus, especially after a pause.
            # After punctuation a spike often lands in the preceding breath.
            # Let the onset move to the first sustained signal in that case.
            target = anchor - 2
            if i == 0 or words[i-1]['pause']:
                candidates = starts[np.r_[True, jumps[1:-1] > 0]]
                nearby = candidates[(candidates >= anchor-8) & (candidates <= anchor+18)]
                if len(nearby):
                    target = nearby[np.argmin(abs(nearby-anchor))]
            trust = .35 if flags[i] else 1
            score += trust*(.095*(left-target)**2 + .1*np.maximum(0, anchor-right-2)**2)
        score -= boundary[right] + (8 if word['pause'] else 1)*(jumps[stop] > 0)
        score[~valid] = np.inf
        best = score.argmin(axis=1)
        dp[1:] = score[np.arange(size), best]
        dp[0] = np.inf
        trace.append(begin[np.arange(size), best])
    if not np.isfinite(dp[-1]):
        raise ValueError("No feasible alignment")
    syllables = []
    end = size
    for i in reversed(range(n)):
        start = trace[i][end-1]
        a, b = int(starts[start]), int(ends[end-1])
        if b-a < 6 or b-a > 58 or crossed[end-1] != crossed[start]:
            flags[i].append('duration/gap')
        if anchors[i] is not None and not a-7 <= anchors[i] <= b+2:
            flags[i].append('anchor distance')
        if words[i]['char'] in '嘿咳嗯儿' or not words[i]['pinyin']:
            flags[i].append('check pronunciation')
        syllables.append(dict(char=words[i]['char'], startMs=a*10, endMs=min(b*10, len(pcm)/24)))
        end = start
    return dict(transcript=result.text, syllables=syllables[::-1],
                anchorsMs=[None if t is None else 10*t for t in anchors],
                review=[dict(index=i, reasons=f) for i, f in enumerate(flags) if f])


def main():
    args = json.load(sys.stdin)
    model = Path(args['model'])
    decoder = sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=str(model/'model.int8.onnx'), tokens=str(model/'tokens.txt'),
        num_threads=3, language='zh', use_itn=False, provider='cpu')
    output = {}
    for item in args['takes']:
        with wave.open(item['path'], 'rb') as f:
            if (f.getnchannels(), f.getframerate(), f.getsampwidth()) != (1, 24000, 2):
                raise ValueError(item['path'])
            pcm = np.frombuffer(f.readframes(f.getnframes()), dtype='<i2').astype(np.float32)/32768
        stream = decoder.create_stream()
        stream.accept_waveform(16000, resample_poly(pcm, 2, 3))
        decoder.decode_stream(stream)
        output[item['id']] = segment(pcm, item['words'], stream.result)
    print(json.dumps(output, ensure_ascii=False))


if __name__ == '__main__':
    main()
