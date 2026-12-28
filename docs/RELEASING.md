# Hajimi 发布指南

[在线体验](https://younai2021.github.io/HajimiProject/) · [离线下载](https://github.com/Younai2021/HajimiProject/releases/latest/download/Hajimi.html) · [运行记录](https://github.com/Younai2021/HajimiProject/actions/workflows/publish.yml)

## 文件放在哪里

| 区域 | 内容 |
| --- | --- |
| 本地 workspace/ | 历史版本、评审图、建议、提示词、制作参考和封面。原工程可保留兼容链接。新克隆无需创建这些文件。 |
| 本地制作工具 | Blender 原件留在 blender/，每期脚本和渲染输出放在 video/projects/ 和 video/output/，均不提交。 |
| Git 主线 | 查看器、模型导出 JSON、配音、动作、网页使用的原画、制作脚本、测试、文档与精选 GIF。video/ 仅提交白名单中的可复用工具和示例。 |
| dist/ | 本机构建与专项检查。发布工作流只上传 dist/publish/site/ 和 dist/publish/offline/，禁止打包整个 dist/。 |

此前已公开的过程文件仍保留在旧提交中。只需最新版源码可使用浅克隆。

## 发布操作

1. PR 只构建和测试。合并到 main 后自动更新 Pages。若 main 最新提交标题以 `[release] ` 开头，构建通过后还会按包版本创建标签和 Release。已有版本保持不变。首次离线发行使用 v0.12.1，保留原 v0.12.0 标签。
2. 后续版本先更新 package.json 和 package-lock.json 中的版本，核对 README 与页面标题，提交并推送 main。在通过测试的提交上打同名标签，例如 `git tag v0.12.2`，再执行 `git push origin v0.12.2`。非标准本地 Git 目录可用 `./scripts/git-local` 替换 `git`。
3. 推送版本标签只发布离线版，标签必须与包版本相符。在 Actions 中手动运行 main 可以重新部署网页并为当前版本补发缺失的 Release。需要修复已发布版本时递增版本号。
4. Pages 发布源选 GitHub Actions。首次部署若提示找不到站点，在 [Pages 设置](https://github.com/Younai2021/HajimiProject/settings/pages) 启用后重跑 Pages 作业。Pages 和 Release 相互独立。
5. 在干净的检出目录运行 `npm ci`、`npm run build:publish`、`node scripts/check-release.mjs`、`npm test` 和 `npm run studio:test`。宣发测试需要 FFmpeg 和中文字体。重复打包前请移走旧的 dist/publish/，构建器不会覆盖已暂存的发布包。

离线版包含模型、动作、语音与原画。将 Hajimi.html 和 SHA256SUMS 放在同一目录，在 macOS 上执行 `shasum -a 256 -c SHA256SUMS` 即可校验。在线版通过相对路径加载带内容摘要的脚本和图片。
