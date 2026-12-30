"""Generate the 80 touch replies with HachiMic's bundled kimi preset.

From the project root run
    python3 scripts/touch-voice.py
    node scripts/touch-align.mjs

HACHIMIC_CLI defaults to ../HachiMic/voice. Raw takes are cached under
workspace/touch-voice/raw. To audition another seed for a specific take,
update RETAKES and rerun the two commands. 0 = 活泼, 1 = 软糯.
"""
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / 'workspace/touch-voice/raw'
CLI = os.getenv('HACHIMIC_CLI', str(ROOT.parent / 'HachiMic/voice'))
RETAKES = {'touch24-0': 492, 'touch36-0': 433, 'touch36-1': 434, 'touch44-1': 450, 'touch53-0': 612}
# The sneeze needs two separate breaths. Keep the canonical text for the captions.
PUNCTUATION = {
    'touch24-0': '我的脸又不是糯米团子！',
    'touch36-0': '阿！阿！阿嚏！',
    'touch36-1': '阿……阿……阿嚏。',
    'touch44-1': '看，星星会发光哦。',
}


def command(*args):
    result = subprocess.run([CLI, *args, '--json'], capture_output=True, text=True, timeout=330)
    if result.returncode:
        raise RuntimeError(result.stdout or result.stderr)
    return json.loads(result.stdout)


def render(i, line, style, speed):
    name = f'touch{i:02}-{style}'
    wav = RAW / (name + '.wav')
    info = RAW / (name + '.json')
    seed = RETAKES.get(name, 119 + i * 2 + style)
    text = line if style == 0 else line.replace('！', '。').replace('～', '……')
    text = PUNCTUATION.get(name, text)
    if info.exists() and wav.exists():
        old = json.loads(info.read_text())
        if (old['text'], old['seed'], old['speed']) == (text, seed, speed):
            return
    # CLI rejects existing targets. Keep a working take until its replacement is ready.
    with TemporaryDirectory(dir=RAW) as folder:
        out = Path(folder) / wav.name
        v = command('say', '--voice', 'kimi', '--speed', str(speed), '--seed', str(seed),
                    '--out', str(out), text)
        if v['voice'] != 'kimi' or v['text'] != text:
            raise ValueError(name + ' voice or transcript mismatch')
        out.replace(wav)
        meta = Path(folder) / info.name
        v['file'] = str(wav)
        meta.write_text(json.dumps(v, ensure_ascii=False))
        meta.replace(info)
        print(name, text, v['heard'], v['warnings'], v['duration'], flush=True)


def main():
    lines = (ROOT / 'docs/交互模式升级清单.md').read_text().split('## 四、')[1].split('## 五、')[0]
    texts = re.findall(r'^\d+\. (.+)$', lines, re.M)
    if len(texts) != 80:
        raise ValueError('请检查升级清单第四节的文案数量')
    status = command('start')
    if status.get('preset_source') != 'bundled' or not status['tts']:
        raise RuntimeError('需要 HachiMic 自带的哈基米音色和 TTS 模型')
    RAW.mkdir(exist_ok=True, parents=True)
    for i, line in enumerate(texts, 1):
        for style, speed in enumerate([1.07, .93]):
            render(i, line, style, speed)


if __name__ == '__main__':
    main()
