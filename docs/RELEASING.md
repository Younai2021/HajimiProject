# Hajimi 发布指南

[项目网页](https://younai2021.github.io/HajimiProject/) · [运行记录](https://github.com/Younai2021/HajimiProject/actions/workflows/publish.yml)

## 文件放在哪里

| 区域 | 内容 |
| --- | --- |
| 本地 workspace/ | 历史版本、评审图、建议、提示词、制作参考和封面。原工程可保留兼容链接。新克隆无需创建这些文件。 |
| 本地制作工具 | Blender 原件留在 blender/，每期脚本和渲染输出放在 video/projects/ 和 video/output/，均不提交。 |
| Git 主线 | 查看器、模型导出 JSON、配音、动作、网页使用的原画、制作脚本、测试、文档与精选 GIF。video/ 仅提交白名单中的可复用工具和示例。 |
| website/ | GitHub Pages 只发布这个目录，包含中英文项目介绍、预览图和下载链接。 |
| dist/ | 本地查看器与打包产物。`dist/publish/site/` 用于测试和自托管，不上传到 Pages。 |

此前已公开的过程文件仍保留在旧提交中。只需最新版源码可使用浅克隆。

## 发布操作

1. PR 只构建和测试。合并到 main 后自动更新 Pages。若 main 最新提交标题以 `[release] ` 开头，构建通过后还会按包版本创建标签和 Release。已有版本保持不变。
2. 同步更新 package.json、package-lock.json、desktop/mac/Info.plist、中英文 README 徽章、index.html 的标题和 website/index.html 的版本链接与文案。为目标版本准备 `docs/releases/vX.Y.Z.md`。使用上面的提交标题发布，或在已通过测试的提交上推送同名标签。非标准本地 Git 目录可用 `./scripts/git-local` 替换 `git`。
3. 推送版本标签只创建 Release，标签必须与包版本相符。在 Actions 中手动运行 main 可以重新部署网页并为当前版本补发缺失的 Release。需要修复已发布版本时递增版本号。
4. Pages 发布源选 GitHub Actions。首次部署若提示找不到站点，在 [Pages 设置](https://github.com/Younai2021/HajimiProject/settings/pages) 启用后重跑 Pages 作业。Pages 和 Release 相互独立。
5. 在干净的检出目录运行 `npm ci`、`npm run build:publish`、`node scripts/check-release.mjs`、`npm test` 和 `npm run studio:test`。宣发测试需要 FFmpeg 和中文字体。重复打包前请移走旧的 dist/publish/，构建器不会覆盖已暂存的发布包。

自 v0.20.0 起，发布任务在 macOS 上运行 `npm run pet:dmg`，使用 macOS SDK 编译 Apple Silicon 版本。打包时检查 arm64 架构，挂载校验签名及资源后，在 Release 附上 `Hajimi-macOS-arm64.dmg` 和 `SHA256SUMS`。下载后在同一目录运行 `shasum -a 256 -c SHA256SUMS` 核对文件。本地打包步骤见[桌面应用说明](../desktop/README.md)。应用内嵌完整离线查看器，单文件 HTML 不单独上传。Pages 部署后会检查公开入口是否为项目介绍页。
