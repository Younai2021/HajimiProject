#!/bin/bash
# Local, optional runtime. Keep checkpoints, packages and build caches off the viewer path.
set -euo pipefail
cd "$(dirname "$0")"
root="$PWD/.runtime"
mkdir -p "$root"
export UV_CACHE_DIR="$root/uv-cache" UV_PYTHON_INSTALL_DIR="$root/python" PIP_CACHE_DIR="$root/pip-cache"
export HF_ENDPOINT="${SING_HF_ENDPOINT:-https://hf-mirror.com}" HF_HOME="$root/hf" TORCH_HOME="$root/torch"
export HF_HUB_DISABLE_XET=1 HF_HUB_DISABLE_IMPLICIT_TOKEN=1 HF_HUB_DOWNLOAD_TIMEOUT=120 HF_HUB_ETAG_TIMEOUT=30
unset HF_TOKEN HF_TOKEN_PATH HUGGING_FACE_HUB_TOKEN HUGGINGFACE_HUB_TOKEN
echo "Hugging Face 镜像 $HF_ENDPOINT"
rev=51383efd921027683c89e5348211d93ff12ac2a8
cd "$root"
if [ ! -d seed-vc/.git ]; then
  git init -q seed-vc
  git -C seed-vc remote add origin https://github.com/Plachtaa/seed-vc.git
fi
if ! git -C seed-vc cat-file -e "$rev^{commit}" 2>/dev/null; then
  git -C seed-vc fetch --depth 1 --no-tags origin "$rev" ||
    git -C seed-vc -c http.version=HTTP/1.1 fetch --depth 1 --no-tags origin "$rev"
fi
git -C seed-vc checkout --detach "$rev"
if [ ! -x venv/bin/python ]; then
  if command -v python3.11 >/dev/null; then
    python3.11 -m venv venv
  elif command -v uv >/dev/null; then
    uv venv --seed --python 3.11 venv
  else
    python3 -m pip install --target "$root/bootstrap" 'uv==0.11.26'
    "$root/bootstrap/bin/uv" venv --seed --python 3.11 venv
  fi
fi
# Use matched stable macOS wheels, exclude the upstream CUDA and nightly indexes.
grep -Ev '^(torch(vision|audio)?[[:space:]]|--|gradio|FreeSimpleGUI|sounddevice)' seed-vc/requirements-mac.txt > inference.txt
venv/bin/python -m pip install -r inference.txt torch==2.6.0 torchaudio==2.6.0 torchvision==0.21.0 'huggingface-hub<1' 'setuptools<81' demucs==4.0.1
venv/bin/python -m demucs --help >/dev/null
(cd seed-vc && ../venv/bin/python inference.py --help >/dev/null)
if ! (cd ../.. && node --input-type=module -e "import {cachedWeights} from './singing/audio.mjs'; process.exit(cachedWeights()?0:1)"); then
  venv/bin/python ../fetch_weights.py
fi
echo '推理环境与模型缓存已准备好。'
