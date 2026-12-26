# Hajimi

[打开离线网页](dist/Hajimi.html) · [建模进度与操作说明](TASKS.md) · [素体版本对比](assets/BodyHD/README.md) · [头发参考与授权](assets/HairReferences/README.md)

## 文件放在哪里

| 用途 | 目录和入口 |
| --- | --- |
| 角色建模 | [主工程](blender/Hajimi.blend)、[独立素体](blender/Hajimi-Base.blend) 和 [Siroino 试验版](blender/Hajimi-Siroino.blend) 分开保存。迁移脚本放在 [blender/migration/](blender/migration/)。 |
| 模型与动作素材 | [assets/VRoid/](assets/VRoid/README.md) 保存角色工程，[assets/Shapeweld/](assets/Shapeweld/) 保存动作。新增素体和发型参考分别放在 [BodyHD/](assets/BodyHD/) 和 [HairReferences/](assets/HairReferences/)。 |
| 原画与配音 | [hajimi card/](<hajimi card/>) 按视角和部位收图，[mannequin/](mannequin/) 保存比例参考，[哈基米配音/](哈基米配音/) 保存音频和时间标注。 |
| 评审与交接 | [suggestion/](suggestion/Hajimi-Face-Handoff.md) 保留现有交接入口。新增评审图放在 [docs/reviews/](docs/reviews/)，例如 [v0.4 评审图](docs/reviews/Hajimi-v04-Review.png)。[头发研究页](docs/hair-study.html) 和 [弹簧数据](docs/hair-springs.csv) 在 docs 下。 |
| 网页与测试 | [src/main.ts](src/main.ts) 是网页入口，[scripts/](scripts/) 存放构建和维护脚本，[tests/](tests/) 存放测试，[dist/](dist/) 存放本机导出结果。 |
| 历史版本 | [v0.8](versions/v0.8/) 的源码和场景数据仍供迁移预览读取。[首次迁移](versions/siroino-initial/) 保留当时的工程和网页。[旧发型脚本](versions/legacy/hair.ts) 已从源码目录归档。 |

## 本地版本管理

在项目根目录运行以下命令。Git 历史保存在隐藏目录 `.hajimi.git/`（纯轻量仓库，不依赖 Git LFS），请随项目一起备份。这里使用独立的 Git 目录，直接运行 `git status` 不会自动找到它。

```sh
./scripts/git-local status -sb
./scripts/git-local log --oneline --decorate -5
```

`v0.9.0` 标记当前轻量化基线。`main` 保存稳定版本，`dev` 用于集成，`feature/body`、`feature/hair`、`feature/face` 和 `feature/voice` 分别用于身体、头发、面部和配音。

多个对话共用这个目录时，切换分支会改变所有对话看到的文件。并行开发可以使用独立工作树。在共享目录提交时，先检查差异，按本次修改的文件路径暂存和提交，避免把其他对话的改动一起提交。

## 本地素材与恢复

Git 仓库保存全部源码、网页导出场景数据（`src/generated/hajimi.json`）、设定原画、配音与 Shapeweld 动作库，克隆后无需 Blender 或 Git LFS 即可构建测试。体量较大的 `.blend` / `.vroid` / `.vrm` 工程文件、下载的 ZIP、第三方发型参考原件、`versions/` 下的历史大文件快照以及 `dist/` 导出结果保留在本机，请另行备份。可在根目录校验现有素材。

```sh
(cd assets && shasum -a 256 -c SHA256SUMS)
(cd assets/HairReferences && shasum -a 256 -c SHA256SUMS && shasum -a 256 -c BOOTH/SHA256SUMS)
```

在独立恢复的副本中，先用 `npm ci` 安装依赖，再运行 `npm run build` 和 `npm test`。网页测试会读取生成的 `dist/Hajimi.html`。日常本地预览使用 `npm run dev`。
