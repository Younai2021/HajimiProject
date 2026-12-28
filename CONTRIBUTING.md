# 🤝 参与贡献 / Contributing to Hajimi Project

<p>
  <a href="#中文指南">中文</a> · <a href="#english-guide">English</a> · <a href="README.md">README</a> · <a href="LICENSE">License</a>
</p>

[发布流程与文件边界 / Release guide](docs/RELEASING.md)

---

<a id="中文指南"></a>

## 中文指南

欢迎参与 **Hajimi Project** 的开发、建模优化、文档完善与测试验收！

### 1. 你可以参与的方向

- **WebGL 与前端交互**：Three.js / MToon 渲染、移动端与 Safari 适配、动作播放器、表情与口型同步优化。
- **3D 建模与动作绑定**：素体比例与权重、头发分束与物理弹簧、服装打版适配及关节防穿插。
- **自动化测试与 QA**：补充 `tests/` 下的几何自交、视口稳定性、口型与动作回归测试。
- **文档与翻译**：完善中英文说明、安装教程与问题排查记录。

### 2. 开发与提交流程

1. 参考 [docs/AGENT_INSTALL.md](docs/AGENT_INSTALL.md) 准备好 Node.js（>= 20）环境并执行 `npm ci`。
2. 建议基于 `dev` 或对应特性分支（`feature/body`、`feature/hair`、`feature/face`、`feature/voice`）创建新分支进行修改。
3. 提交 Pull Request 前，请确保本地构建与测试全部通过：
   ```sh
   npm run build
   npm test
   ```
4. 若改动涉及 Blender 工程，请先同步导出并运行对应几何检查：
   ```sh
   npm run body && npm run body:check       # 素体工程改动
   npm run blender && npm run blender:check # 头部 / 旧着装改动
   ```
5. 本项目本地使用隐藏目录 `.hajimi.git/`（无需 Git LFS），本地日常检查可运行 `./scripts/git-local status -sb`。

### 3. 素材与合规红线（请务必遵守）

- **不提交大体积二进制产物**：`.blend`、`.vrm`、`.vroid`、`.zip`、`dist/` 与历史预览快照均在 `.gitignore` 中排除，请勿强制加入提交。
- **禁止上传受限第三方原件**：凡标注禁止再分发或非商用的第三方素材（如 VRoid `Preset_Tx`、BOOTH 发型参考包等，详见 [docs/REFERENCES.md](docs/REFERENCES.md)），严禁上传至仓库或 PR。
- **许可协议**：向本仓库提交的原创代码与文档即视为同意按项目主协议 **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)** 发布。

---

<a id="english-guide"></a>

## English Guide

Contributions to **Hajimi Project** — across WebGL engineering, 3D rigging, QA tests, and documentation — are welcome!

### 1. Areas to Contribute

- **WebGL & Frontend**: Three.js / MToon shaders, Safari & mobile optimization, motion playback, facial expressions, and lip-sync.
- **3D Modeling & Rigging**: Body proportions, skinning weights, hair guide chains, outfit refitting, and collision clearance.
- **Automated Tests & QA**: Geometry intersection checks, viewport framing tests, and animation regression coverage under `tests/`.
- **Docs & Localization**: Bilingual docs, agent setup guides, and troubleshooting notes.

### 2. Workflow & Verification

1. Set up Node.js (>= 20) following [docs/AGENT_INSTALL_EN.md](docs/AGENT_INSTALL_EN.md) and install dependencies with `npm ci`.
2. Branch from `dev` (or a feature track: `feature/body`, `feature/hair`, `feature/face`, `feature/voice`) and open a Pull Request.
3. Verify builds and tests pass before submitting:
   ```sh
   npm run build
   npm test
   ```
4. If your changes touch Blender authoring files, re-export and run geometry verification:
   ```sh
   npm run body && npm run body:check       # Base body updates
   npm run blender && npm run blender:check # Head / legacy costume updates
   ```

### 3. Asset & Licensing Guardrails

- **Keep the repo lightweight (no Git LFS)**: Do not force-add `.blend`, `.vrm`, `.vroid`, `.zip`, or `dist/` artifacts.
- **Never commit restricted third-party assets**: Assets marked non-redistributable (such as VRoid `Preset_Tx` or BOOTH hair reference packages listed in [docs/REFERENCES_EN.md](docs/REFERENCES_EN.md)) must remain local only.
- **License**: By submitting original code or documentation to this repository, you agree to license your contributions under the **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)**.
