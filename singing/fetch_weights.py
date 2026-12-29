"""Fill the isolated V1 F0 caches from public model metadata and verified blobs."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import re
import time
import requests

ENDPOINT = os.environ.get('SING_HF_ENDPOINT') or 'https://hf-mirror.com'
BASE = Path(__file__).resolve().parent/'.runtime'/'seed-vc'/'checkpoints'
FILES = {
    'Plachta/Seed-VC': ['DiT_seed_v2_uvit_whisper_base_f0_44k_bigvgan_pruned_ft_ema_v2.pth',
                        'config_dit_mel_seed_uvit_whisper_base_f0_44k.yml'],
    'openai/whisper-small': ['model.safetensors','config.json','preprocessor_config.json'],
    'nvidia/bigvgan_v2_44khz_128band_512x': ['bigvgan_generator.pt','config.json'],
    'lj1995/VoiceConversionWebUI': ['rmvpe.pt'],
    'funasr/campplus': ['campplus_cn_common.bin']
}
def request(path, **kw):
    # Don't send local user credentials to a third-party mirror.
    r=requests.get(ENDPOINT.rstrip('/')+'/'+path, timeout=(15,100),auth=lambda req:req,**kw)
    r.raise_for_status()
    return r

def verify(path, digest, size):
    if not path.is_file() or path.stat().st_size!=size: return False
    h=hashlib.sha256() if len(digest)==64 else hashlib.sha1(b'blob %d\0'%size)
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()==digest

def fetch(repo,name,info,revision,store):
    digest=info.get('lfs',{}).get('sha256') or info['blobId']
    size=info['size']
    if not re.fullmatch('[a-f0-9]{40}|[a-f0-9]{64}',digest) or size<=0: raise ValueError(name)
    blob=store/'blobs'/digest
    partial=blob.with_suffix('.part')
    dest=store/'snapshots'/revision/name
    dest.parent.mkdir(parents=True,exist_ok=True)
    blob.parent.mkdir(parents=True,exist_ok=True)
    if not verify(blob,digest,size):
        print('Fetching',name,size,flush=True)
        for attempt in range(4):
            try:
                if partial.exists() and partial.stat().st_size>=size:
                    if verify(partial,digest,size):break
                    partial.unlink()
                pos=partial.stat().st_size if partial.exists() else 0
                hdr={'Range':f'bytes={pos}-'} if pos else {}
                with request(f'{repo}/resolve/main/{name}',stream=True,headers=hdr) as r:
                    if r.status_code==206 and not r.headers.get('Content-Range','').startswith(f'bytes {pos}-'):
                        raise ValueError('Unexpected range')
                    with partial.open('ab' if r.status_code==206 else 'wb') as f:
                        for chunk in r.iter_content(1024*1024):
                            f.write(chunk)
                            if f.tell()>size: raise ValueError('Size mismatch')
                if not verify(partial,digest,size):raise ValueError('Digest or length mismatch')
                break
            except (ValueError,requests.RequestException) as e:
                print(name,type(e).__name__,str(e).split('?')[0][:160],flush=True)
                if attempt==3:raise RuntimeError(name) from None
                time.sleep(2**attempt)
        os.replace(partial,blob)
    if not dest.exists():dest.symlink_to(os.path.relpath(blob,dest.parent))
    if dest.resolve()!=blob.resolve() and not verify(dest,digest,size): raise RuntimeError(name)
    print('Verified',name,flush=True)

def cache_dir(repo):
    root=BASE/'hf_cache' if repo.startswith(('nvidia/','openai/')) else BASE
    return root/('models--'+repo.replace('/','--'))

def download(repo):
    for attempt in range(3):
        try:
            data=request('api/models/'+repo+'?blobs=true').json()
            rev=data['sha']
            if not re.fullmatch('[0-9a-f]{40}',rev):raise ValueError(repo)
            entries={f['rfilename']:f for f in data['siblings']}
            if not all('size' in entries[n] for n in FILES[repo]):raise ValueError('Missing size')
            break
        except Exception as e:
            print(repo,type(e).__name__,str(e)[:150],flush=True)
            if attempt==2:raise RuntimeError(repo) from None
            time.sleep(3)
    store=cache_dir(repo)
    for name in FILES[repo]:fetch(repo,name,entries[name],rev,store)
    (store/'refs').mkdir(exist_ok=True)
    (store/'refs'/'main').write_text(rev)

    return {str((store/'snapshots'/rev/name).relative_to(BASE)):entries[name]['size'] for name in FILES[repo]}

if __name__=='__main__':
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        files={k:v for group in pool.map(download,FILES) for k,v in group.items()}
    (BASE/'singing-weights.json').write_text(json.dumps(files,indent=2))
    print('Verified all',len(files),'files')
