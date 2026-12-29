# Hajimi Studio

为哈基米制作系列视频。哈基米始终担任主持人。分镜 JSON 决定台词、演示内容和镜头顺序。每期使用自己的制作目录，网页和原来的发布片不用改。

## 开始一期

在 Hajimi 仓库根目录执行。先用内置录音试跑一个技术讲解短片。

```sh
npm run studio -- init explain video/projects/lips.json
npm run studio -- prepare video/projects/lips.json
npm run studio -- render video/projects/lips.json
```

预览在 `video/output/promo/lips/preview.mp4`。`init` 不覆盖已有脚本。`prepare` 只准备配音、对齐和字幕。`subtitles` 追加透明字幕，跳过 3D 与网页采集。`render` 生成各层并合成成片。以上三个制作命令都接受一个额外参数作为输出目录，新一期请用不同目录。

| 模板 | 一期的内容 | 音源与底片 |
| --- | --- | --- |
| [update](examples/update.json) | 版本更新，含新旧版本同动作对比 | 新台词使用 HachiMic。尾巴示例读取本机 v0.12 快照和当前网页，可改成两个实录文件 |
| [feature](examples/feature.json) | 竖版单功能展示和慢放 | 内置配音和仓库中的猫耳演示 GIF |
| [explain](examples/explain.json) | 技术讲解，包含全屏主持、口型示例和要点 | 内置配音，无需 HachiMic 或浏览器 |

```sh
npm run studio -- init update video/projects/tail.json
npm run studio -- init feature video/projects/ears.json
npm run studio:test
```

`npm run promo` 保留一段式制作入口，默认演示三段配音。直接传入 [demo.json](examples/demo.json) 或 [hachimic.json](examples/hachimic.json) 也可以。JSON 内的素材路径相对脚本文件解析。默认的 `video/projects` 和 `video/output` 均不进 Git。

## 依赖

- 从项目根目录运行，Node.js 22、项目 npm 依赖、FFmpeg 和 ffprobe。FFmpeg 需要 libx264、prores_ks、AAC。字幕使用系统中文字体，默认优先 Avenir Next 和冬青黑体。
- 3D 头像沿用 macOS 离线渲染环境，Koffi 2.15.1、Chromium Headless Shell 的 ANGLE 和 SwiftShader。找不到时设置 `KOFFI_PATH` 为 Koffi 模块目录，`ANGLE_DIR` 为包含 libEGL.dylib、libGLESv2.dylib、libvk_swiftshader.dylib 的目录。仅字幕、声音或无主持人镜头不加载这个后端。
- 头像每次制作直接打包当前 `src`、PC 模型和虹膜。网页实录使用独立构建的 `dist/Hajimi.html`，改动网页或模型后先运行 `npm run build`。实录另需 Playwright Chromium。本机已测 playwright-core 1.56.1，可用 `PLAYWRIGHT_CORE` 和 `CHROME` 指定安装位置。使用现成录屏时不启动浏览器。
- 可选的 HachiMic 工作室单独安装，默认使用同级目录 `../HachiMic/voice`，也可设置 `HACHIMIC_CLI` 为可执行文件的绝对路径。自动对齐还需要听写模型。工作室保留自己的模型和音色目录，框架不会安装、升级或关闭工作室。

## 分镜写法

```json
{
  "title": "哈基米的耳朵",
  "version": "开发预览",
  "format": "16:9",
  "scenes": [
    {"id":"ask","template":"全屏主持","bank":"02","emotion":"疑惑"},
    {"id":"ear","template":"功能演示","action":"ear:perk","title":"双耳竖起","durationMs":2600},
    {"id":"again","template":"慢动作回放","source":"@ear","rate":0.5,"offsetMs":300,"durationMs":3000},
    {"id":"bye","template":"结尾互动","title":"下次见！","durationMs":1600}
  ]
}
```

每个镜头建议填写稳定的 `id`，使用英文、数字、下划线或短横线。时长单位为毫秒，帧率固定为 60。支持 `16:9`、`9:16`、`1:1`、`4:3` 和 `3:4`，也可以指定偶数 `width` 和 `height`。无台词镜头须给出 `durationMs`。有台词时默认前置 300 ms，句间 200 ms，结尾留 350 ms。明确时长后会拒绝截断台词。底片不足时停在末帧。镜头时间以帧为单位累加。

| template | 主要配置 |
| --- | --- |
| 片头、结尾互动 | `title`、`subtitle`、`version`，自动使用星空和猫咪转场 |
| 全屏主持 | 正中头肩特写，使用 900 像素透明源和居中字幕 |
| 小窗讲解 | `source` 可接录屏或图片。无底片时生成星空背景 |
| 功能演示 | `source` 文件、`action` 单动作或 `steps` 操作序列 |
| 版本对比 | `before`、`after` 可用文件、`current` 或本地版本号如 `v0.12`。横版左右、竖版上下，可传 `labels` 数组 |
| 局部特写 | `focus` 可用 tail、hair、head、eyes、hands、knees、shoes，或 [中心 x, 中心 y, 取景比例]。预设针对全身默认构图，是固定取景框 |
| 慢动作回放 | `source` 指向素材或 `@前序镜头ID`，`offsetMs` 为入点，`rate` 默认为 0.5。回放画面，原声不重复混入 |
| 技术讲解、更新清单 | `items` 为至多五行要点。讲解默认带小窗，清单可设置 `pip: true` |

`steps` 例如 `["back",{"atMs":600,"action":"tail_swing"}]`。可用 front、side、back、wave、bow、walk、idle、tail_swing、tail_flick、tail_lift、sleeves、socks、shoes，或 `mood:生气`、`ear:perk`、`clip:Wave`。浏览器按真实页面控件逐帧执行。`clean: true` 隐藏控制栏。旧版必须有对应的控件，缺少旧网页时用录屏替代。需要精准衔接时优先引用原始素材，带底片的 `@id` 引用该镜头的底片，无底片的引用该镜头成片。

`highlight: [x,y,w,h]` 在画面归一化坐标绘制重点框，`clicks: [[毫秒,x,y]]` 绘制点击光圈。标注在右侧时小窗自动移到左侧，手动指定的镜头 `pip.side` 优先。`transition: false` 关闭猫咪转场，`progress: false` 关闭全片小鱼干进度条。

## 主持、配音和字幕

- 一句台词可用 `bank: "01"` 至 `"08"`，`take` 为活泼或软糯。已有 WAV 使用 `file` 和 `dialogue`。新台词只写 `dialogue`，并在项目根对象设 `"voice":{"plugin":"hachimic","id":"kimi","speed":1,"seed":13}`。多句写 `lines` 数组，每句用 `text` 代替 `dialogue`，可单设 `startMs`、`seed`、`speed`。时间相对该镜头开头。
- `emotion` 可选正常讲解、兴奋、炸毛、害羞、委屈、得意、疑惑、认真。对显式台词按关键词和标点推断，可手动指定。表情、耳朵、眼神、头部姿态和字幕随情绪调整。多句里可以用 `mood`、`ear`、`style` 覆盖默认值，用 `variant` 选择 0 到 2 的节奏变化。
- 使用已有标注时，每句写 `syllables`，如 `[{"char":"嗨","startMs":80,"endMs":400}]`，时间相对该句 WAV。读音、样本包络和字幕共用同一时钟。没有标注时指定 `"aligner":"hachimic"` 使用已安装的听写环境，或用 `"aligner":"sensevoice"` 并设置 `ALIGN_PYTHON`、`SENSEVOICE_DIR`。后者需要 numpy、scipy、sherpa-onnx、model.int8.onnx 和 tokens.txt。检查每镜 timeline.json 的 review，自动结果仍需核听。
- 中文发音驱动遇到英文时用 `reading` 提供对应汉字读音。比如 `"reading":"发爱不扣定","caption":[{"text":"Vibe ","count":3},{"text":"Coding","count":2}]`，count 是该词占用的发音数。`caption: false` 关闭该句字幕。
- `pip` 可设 false 或 `{"side":"right","size":360,"margin":36,"bottom":152,"fadeMs":250,"windowsMs":[[0,2200]]}`。区间左闭右开，相对镜头起点，省略时全程显示。小窗透明源为 540 × 540。位置与字幕尺寸按画面短边相对 1080 缩放。
- 常规紫边 normal、炸毛品红 angry、柔白金边 soft、逐字累计强调 impact。项目或镜头级 `subtitles` 可设 `font`、`scale`、`bottom`、`colors`、`highlight`。`colors` 用样式名指定描边色。超出安全区会换行，最多两行。
- 项目级 `music` 例如 `{"file":"bed.wav","volume":0.22}`。只用有权使用的本地音源。音乐循环覆盖全片，在说话时自动降低，尾部淡出。每镜 `sfx` 例如 `[{"file":"click.wav","atMs":650,"volume":0.4}]`。演示底片默认静音。

## 改稿和交付

每个镜头分别缓存合成录音、自动对齐、网页采集、头像、动态字幕、包装和预览。修改一镜后重跑同一命令和输出目录即可。换配音种子或 `voice.revision` 触发重配，改变 `alignmentRevision` 触发自动对齐重算。模型更新只影响使用 3D 的镜头和依赖它们的合成。音乐和音效独立混合，改音轨可以复用全片画面。不要同时向同一输出目录制作两次。

- `preview.mp4` 是 H.264 / AAC 成片，`picture.mp4` 是无声画面，`voice.wav`、`mix.wav` 分别是全片干声和混音，`captions.srt` 用于二次编辑。
- `scenes/镜头ID/` 保存 `avatar.mov`（有主持人时）、`captions.mov`、`graphics.mov` 三种 ProRes 4444 透明层及局部预览。它们占空间较大，不能在还需复用时删除。
- `timeline.json` 记录帧边界。`project.json` 已绑定标准化 WAV 和标注。保持它和 `scenes` 目录的相对位置，手工改字界后，向**另一个输出目录**运行 `render`。重放配音无需 HachiMic。外部录屏、音乐和网页快照仍需保留。

## 插件接口

`plugins/hachimic.mjs` 通过本地 CLI 的 start、say 调用预设。文本走 UTF-8 标准输入，临时 WAV 在读取后删除，不开麦、不外放。`kimi` 必须是随附预设。用 `prepare(path,out,plugins)` 注入其他本地提供者，其中 `plugins` 是插件名到异步加载函数的映射。模块导出 `synthesize({text,voice,speed,seed})`，返回 `{wav,syllables?}`。独立对齐提供者导出 `align(takes)`，按临时 ID 返回包含 syllables、transcript 和 review 的记录。内置录音和带标注的 WAV 均跳过插件加载。

角色、配音及第三方素材的授权沿用仓库 [来源说明](../../docs/REFERENCES.md)。本地制作不会发布、推送或修改工作室仓库。

## 每期的封面交付

无论成片方向，`studio` 和 `promo` 的 `render` 默认在本期输出目录生成 `covers/` 和 `covers.zip`。每个比例单独排版，检查人物、标题和画面边缘后再投稿。

| 方向 | 宽高比 | JPEG 尺寸 |
| --- | --- | --- |
| 横版 | 16:9 | 3840 × 2160 |
| 横版 | 4:3 | 2880 × 2160 |
| 竖版 | 3:4 | 2160 × 2880 |

默认使用本期标题和透明角色轨。没有可用角色轨时取成片时长 35% 处的画面。若画面已有字幕或标题，建议在项目 JSON 顶层指定 `"cover":{"title":"封面短标题","image":"art/host.png"}`，图片路径相对项目 JSON。也可以改用 `"cover":{"atMs":1200}` 指定成片取帧时间。图片优先。

只重做封面时执行 `npm run studio -- covers video/projects/lips.json`，自定义输出目录需与渲染时一致。`prepare` 和 `subtitles` 不触发封面生成。独立 MV 或其他自定义工作流调用 `video/promo/covers.mjs` 的 `exportCovers(out, (ctx, width, height, ratio) => {...})`，按逻辑画布排版，由模块统一以两倍尺寸导出并打包。
