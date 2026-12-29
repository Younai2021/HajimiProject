#!/bin/bash
# Run from Finder or a local terminal. No changes to the user's shell configuration.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
trap 'echo "安装或试音未完成。请查看上方错误。下载缓存会保留。"' ERR
for tool in node git ffmpeg ffprobe; do
  command -v "$tool" >/dev/null || { echo "未找到 $tool"; exit 1; }
done
echo "1/3  准备独立环境"
bash singing/setup.sh
echo "2/3  检查环境"
node singing/cli.mjs doctor
echo "3/3  使用内置问候语测试 Demucs 和 Seed-VC，首次运行需要下载模型"
mkdir -p singing/.runtime/smoke
node singing/cli.mjs run singing/.runtime/smoke --audio "哈基米配音/活泼/01-打招呼.wav" --steps 10 --out singing/output/smoke
echo "测试完成。混音保存在上方打印的目录，没有自动播放。"
