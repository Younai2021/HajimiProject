# Hajimi Singing

独立的本地命令行工具。网页、离线 HTML 和 HachiMic 代码均无需改动。先在仓库根目录安装项目的 Node 依赖，确保本机有 Node 22、FFmpeg、ffprobe。歌曲素材、歌词、工作目录和模型默认不提交 Git。

## 按项目制作翻唱

通用管线只处理声音和可选的歌词时间轴。歌曲、音色和局部修音参数由项目提供。场景、动作、表情和镜头由下游项目决定。更换画面时直接复用 `mix.wav`、`vocal.wav` 和可选的 `timeline.json`。

在仓库根目录运行。每首歌一份 `cover.json`。初始化会创建目录，已有配置会保留并报错。把有权使用的音频放到项目目录，修改 JSON 中的文件名，再执行制作。

```sh
npm run sing -- init music_demo/demo
# 默认读取 music_demo/demo/song.wav
npm run sing -- build music_demo/demo/cover.json
```

只要音色转换时，执行 `npm run sing -- convert music_demo/demo/cover.json`。最小配置为 `{"vocal":"dry.wav","reference":"voice.wav"}`。输出 `aligned.wav` 和 `remix.json`，跳过歌词、修音与混音。需要混音时再对 remix.json 运行 build。也可以直接调用模块，返回值是新建的输出目录。

```js
import {runProject} from './singing/pipeline.mjs'
const out = await runProject('music_demo/demo/cover.json', 'convert')
```

完整歌曲会先用 Demucs 分离人声与伴奏，再用 Seed-VC 换声。已有分轨时，删除 `audio`，改用 `vocal` 和可选的 `bed`。已有转换结果时再填写 `converted`，此时音频制作只需 Node、项目依赖、带 libmp3lame 的 FFmpeg 和 ffprobe。仅提供 `audio` 和 `converted` 时仍需运行分离。所有路径相对于 JSON 文件，缺省输出到仓库的 `singing/output/项目目录名/build-随机串`，可通过 `out` 改父目录。

下面是一份使用已有分轨和转换干声的配置。时间单位都是毫秒。按实际素材删改可选字段，尤其是修音和试听区间。

```json
{
  "title": "演唱示例",
  "vocal": "dry.wav",
  "bed": "backing.wav",
  "converted": "take.wav",
  "lyrics": "song.lrc",
  "advanceMs": 0,
  "balance": true,
  "vocalDb": 0,
  "edits": [
    {"range": [500, 800], "mute": true},
    {"range": [1000, 1600], "gainDb": -2},
    {"range": [2000, 2600], "file": "patch.wav", "offsetMs": 250, "fadeMs": 20}
  ],
  "preview": [[0, 3000], [5000, 9000]]
}
```

- 本地换声可用 `reference` 指定音色参考，默认使用内置 kimi。推理步数 `steps` 默认 30，范围 1 到 100。
- `advanceMs` 在 ±120 ms 内补偿换声延迟，正数提前，空缺补零。默认 0。三轨需来自同一版本。
- `balance` 默认启用 55 Hz 高通与跟随原唱的缓慢增益调整。已完成响度处理的干声请设为 false。`vocalDb` 仅调整混音中的人声音量。
- `edits` 按顺序处理，区间左闭右开，淡入淡出在区间内，默认各 16 ms。替换音频从 `offsetMs` 开始截取，默认从头开始，允许同时调增益。局部重唱需准备好对应片段并指定切点。可用 `preview` 把多个片段按顺序拼成试听 MP3。
- `lyrics` 显式指定 LRC，自动读取旁边的同名 timing.json 和项目目录的 readings.json，也可用 `readings` 指定词表。逐字时间优先使用标注，缺少时从修音后的干声估计。识别不到读音时保留原文字幕。

### 本地分轨，GPU 换声

```sh
npm run sing -- pack music_demo/demo/cover.json
```

打包前去掉 `converted`。命令仅生成本地文件。将生成的 Hajimi-Input.zip 交给 [GPU 笔记本](Hajimi-Singing.ipynb)，里面只有人声 vocals.flac 和音色参考 kimi.wav，每轨小于 100 MB。笔记本固定使用 30 步。把返回的 Hajimi-Vocal.wav 放到同一工作目录，运行 `npm run sing -- build 工作目录/resume.json`。也可以把 resume.json 中的 converted 改为其他工具返回的 WAV 或 FLAC。伴奏、配置和歌词留在本机。

### 复用中间结果

| 文件 | 用法 |
| --- | --- |
| project.json | 已分轨的项目，用 build 重新换声时移除可能已有的 converted |
| remix.json | 直接复用对齐后、修音前的干声。调好参数后用 build 重混，跳过分离和换声 |
| vocal.wav / vocal.flac | 前者是修音后的浮点干声，后者是独立峰值归一化的 24 位干声 |
| mix.wav / mix.flac / mix.mp3 | 44.1 kHz 立体声母带，前两者为 24 位，MP3 为 320 kbps |
| report.json | 样本数、尾差、音高统计和修音摘要。score.gain 是估计值，项目混音使用 balance 和 vocalDb |
| timeline.json / captions.srt | 有歌词时生成。行时间为绝对毫秒，syllables 为句内相对毫秒，timing 标记 provided、estimated 或 none |

例如，换声前中断可用 `npm run sing -- build 工作目录/project.json` 复用分轨。仅需调整混音时编辑 remix.json，再运行 `npm run sing -- build 工作目录/remix.json`。中间配置引用本机文件，保留对应工作目录。每次 build 都新建目录，沿用原项目的输出父目录。

## 旧命令与 Studio 兼容入口

下列 run、finish 和 render 保留旧版视频工程的工作方式。项目命令 convert、pack 和 build 独立运行，不加载视频模块。

### 先检查素材

```sh
npm run sing -- inspect "video/audio/ref"
npm run sing -- doctor
npm run sing:test
```

每首歌单独建目录。放入可直接读取的 WAV、FLAC、MP3、M4A 等音频，可选 UTF-8 的 LRC 歌词文件。同类文件有多份时用 `--audio` 和 `--lyrics` 指定。支持逐句 LRC、同一行多个时间戳、offset、文件开头的 JSON 署名。空时间戳和常见片尾署名会结束上一句，不驱动口型。最后一句没有结束时间时，以音频末尾为上限。

英文、数字等读音可在歌曲文件夹中放 `readings.json`，例如 `{"Hello":"哈喽"}`。读音只用于口型，字幕保留原文。inspect 报告 missing 中列出未映射的词。

同名的 `曲名.timing.json` 可指定每句逐字时间。可选 readings 字段记录英文单词的近似口型读音，lines 数组中的 startMs 和 endMs 为整首歌的绝对毫秒时间，syllables 中的 char、startMs、endMs 对应该句的单个读音和相对毫秒时间。修改歌词后若标注失配，工具会报告行号。可修正标注或移走该文件再让工具估计时间。空白 LRC 时间戳标记上一句的结束时间。

## 本地推理

在 Mac 上可双击 [Install-and-Test.command](Install-and-Test.command)。它会安装独立环境并用内置打招呼录音跑一次分离和换声，结果写入 singing/output/smoke 下的新目录。此项检查只验证推理流程，演唱效果需用实际人声评估。

安装和推理默认使用 `https://hf-mirror.com` 下载 Hugging Face 公共权重，禁用 Xet 与隐式登录令牌。仅本模块生效，可用 `SING_HF_ENDPOINT` 指定其他可信地址。GitHub 源码、Python 依赖与 Demucs 权重仍从各自来源下载。如下载中断可再次运行，已完成的模型缓存会保留。

在 Apple Silicon Mac 上使用 `bash singing/setup.sh` 创建可选环境。脚本从 GitHub 获取指定版本的 [Seed-VC](https://github.com/Plachtaa/seed-vc)，使用 Python 3.11 或 uv 创建独立环境，经 PyPI 安装依赖和 [Demucs](https://github.com/facebookresearch/demucs)。找不到两者时会先安装私有 uv。首次安装需要联网并校验模型。可用 `SEED_VC_DIR` 和 `SING_PYTHON` 指向已有的可信安装。doctor 检查依赖和已校验清单内的文件大小，实际模型需要用音频验证。

```sh
npm run sing -- run "video/audio/ref" --steps 30
npm run sing -- run music_demo/demo --vocal dry.wav --bed backing.wav
npm run sing -- finish music_demo/demo --vocal dry.wav --converted converted.wav --bed backing.wav
```

- run 使用完整歌曲时先由 Demucs 双轨分离，进程退出后再运行 Seed-VC。提供干声时跳过分离，伴奏可省略。默认目标为 [HachiMic 参考录音](https://github.com/Hajimi0721owo/HachiMic/tree/main/presets) 中的基米-miao.wav，副本见 references/kimi.wav 和[素材许可](references/LICENSE.md)。
- 采用原始 F0 条件、零移调、关闭自动调高、时长系数 1。模型输出有可能偏离源音高。Mac 默认由上游脚本选择设备。使用 MPS 时，兼容入口将 RMVPE 输出的音高数组转为单精度。可在命令前加 `SING_DEVICE=cpu` 强制 Mac 使用 CPU。
- finish 仅处理已有的转换结果，不执行分离或换声。三轨须从同一起点开始，超过 120 ms 的长度差会终止。小幅尾差以原轨样本数补齐或裁尾，不做变速。无歌词时仅输出音频与报告。

### 仅补齐歌声模型

若已有 Python 环境且人声分离能工作，可在项目根目录单独运行以下命令。下载器从镜像读取公开模型信息，跟随 HTTPS 重定向，保留断点，并根据仓库文件信息复核完整性。所有文件就绪后运行时会离线加载本地缓存。

```sh
singing/.runtime/venv/bin/python singing/fetch_weights.py
npm run sing -- doctor
```

## run 和 finish 的导出

每次在 singing/output/歌曲名 下创建新目录，也可用 `--out` 指定父目录。kimi.wav 为转换后对齐的单声道人声，mix.wav 是 44.1 kHz 24 位立体声混音。report.json 包含有声窗口匹配数和音高偏差估计，单位为音分，100 音分为一个半音。无可靠匹配时显示 null，匹配少时请人工核听。该估算对气声、和声、八度误判较敏感。

有歌词时读取独立人声的能量，按句估计逐字边界。可设置 ALIGN_PYTHON 和 SENSEVOICE_DIR 调用已有 SenseVoice 环境辅助对齐。长音、识别不足的片段沿用估计。请检查 alignment.json 和 captions.srt，在 studio.json 中校正句内 syllables 后渲染。

```sh
npm run sing -- render "上一步打印的工作目录"
```

复用项目的 60 fps 角色渲染与字幕系统。口型由人声驱动，最终 performance.mp4 配完整混音。透明视频中间文件较大，建议先用短片测试。重复渲染前请移走旧的 performance.mp4。
