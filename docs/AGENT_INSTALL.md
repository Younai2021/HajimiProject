# 🤖 Agent 一键安装与运行指南

<p>
  <strong>中文</strong> · <a href="AGENT_INSTALL_EN.md">English</a> · <a href="../README.md">← 返回 README</a>
</p>

本指南专为 **AI Coding Agent**（如 Antigravity、Codex、Cursor、OpenCode 等）编写，用于在本机安全、无交互地完成 **Hajimi Project** 的环境检查、依赖安装、离线网页构建与本地预览。

---

## 1. 给用户：复制发送给你的 Agent

直接将下面这段指令发给可操作本机终端的 Agent 即可：

```text
请阅读本仓库的 docs/AGENT_INSTALL.md，按其中的标准步骤帮我完成 Hajimi Project 的本地安装、构建与测试：
1. 先检查 Node.js（>= 20）、npm 和磁盘空间，简短汇报环境情况；
2. 执行 npm ci、npm run build 和 npm test 验证全部通过；
3. 告诉我离线网页 dist/Hajimi.html 的路径，并按我需要决定是否启动 npm run dev 本地预览；
4. 不要修改 blender/ 工程文件，不要改动 Git 分支，也不要自动提交或推送。
```

---

## 2. 给 Agent：标准执行步骤

> **前置说明**：仓库已自带网页导出数据（`src/generated/hajimi.json` 与 `src/generated/siroino.json`）、原画、16 条中文配音与 30 段 VRMA 动作，**无需安装 Blender 或 Git LFS** 即可完成全部前端构建与测试。

### Step 0 · 环境预检

```sh
node -v    # 需要 Node.js >= 20
npm -v     # 需要 npm >= 10
df -h .    # 建议预留 >= 500 MB 空闲空间（含 node_modules 与 dist 离线导出）
```

若本机未克隆仓库，先获取代码（本仓库不依赖 Git LFS）：

```sh
git clone https://github.com/Younai2021/HajimiProject.git
cd HajimiProject
```

### Step 1 · 安装前端依赖

```sh
npm ci
```

### Step 2 · 构建单文件离线网页

```sh
npm run build
```

构建完成后，会在 `dist/` 下生成无需服务器、双击即可直接打开的离线网页：

| 产物 | 用途 |
| --- | --- |
| `dist/Hajimi.html` | 主线完整交互预览（支持动作库、25 种表情、配音口型与 `T` 切换素体/旧着装） |
| `dist/Hajimi-Body.html` | v0.12 人台拟合素体专项预览 |
| `dist/Hajimi-Siroino.html` | Siroino PC 等比原模 vs v0.12 人台修形对比页 |
| `dist/Hajimi-Temples.html` | 刘海与鬓发特写预览 |
| `dist/Hajimi-Expressions.html` | 25 种实时组合表情特写 |

### Step 3 · 运行自动化验收测试

```sh
npm test
```

> 注意：`tests/viewer.test.mjs` 会校验构建产物 `dist/Hajimi.html`，请务必先执行 `npm run build` 再运行 `npm test`。

### Step 4 · 启动开发预览（可选）

若用户需要更快的本地热更新预览（按需读取资源，不必一次性解码离线单文件）：

```sh
npm run dev
# 默认监听 http://127.0.0.1:5173
```

---

## 3. 给 Agent：Blender 同步命令（仅在修改模型时执行）

仅当用户本机已安装 Blender 5.x 并主动修改了 `blender/` 下的 `.blend` 文件时，才需要执行以下命令：

```sh
npm run body          # 从 blender/Hajimi-Base.blend 导出 v0.12 人台素体并重建网页
npm run body:check    # 校验 32 段动作的颈口、非邻接面自交与接地误差
npm run blender       # 从 blender/Hajimi.blend 导出头部及旧着装并重建网页
npm run blender:check # 校验 Blender 主工程与网页导出数据一致性
```

---

## 4. 给 Agent：操作边界与注意事项

- **不覆盖模型工程**：禁止在未经用户明确要求的情况下运行 `blender:create`、`body:create` 或覆盖任何 `blender/*.blend` 文件。
- **本地仓库目录约定**：若项目采用独立隐藏目录 `.hajimi.git/`，请统一通过 `./scripts/git-local` 查看状态，切勿直接假设 `.git` 存在；未经用户授权不要切换分支、提交或推送。
- **授权与合规**：本项目采用 **MIT + NO CLAUDE License (MITNC-1.0)**（见 [LICENSE](../LICENSE)）；第三方素材（如 VRoid 预设、BOOTH 参考包）各自受原协议约束，见 [REFERENCES.md](REFERENCES.md)。

---

## 5. 常用交互快捷键速查

构建完成后，可一并提示用户以下常用按键：

| 按键 / 操作 | 功能 |
| --- | --- |
| 鼠标拖动 / `Shift` + 拖动 / 滚轮 | 旋转视角 / 平移画面 / 缩放 |
| `F` / `H` / `T` | 切换全身与特写 / 切换露额发型 / 切换素体与着装 |
| `L` / `V` / `P` / `R` | 打开 30 段动作库 / 播放或暂停配音 / 冻结姿势 / 重置视角 |
| `1`–`9` | 快捷机位（正 / 右 90° / 背 / 左 45° / 右 45° / 左 90° / 135° / 俯视） |
| `I` / `W` / `B` / `G` / `U` / `D` / `A` | 指星 / 挥手 / 鞠躬 / 行走 / 抬头 / 低头 / 展臂 |
| `S` / `Shift + S` | 保存高清截图 / 导出透明背景截图 |
