# 🤖 Agent One-Click Install & Run Guide

<p>
  <a href="AGENT_INSTALL.md">中文</a> · <strong>English</strong> · <a href="../README_EN.md">← Back to README</a>
</p>

This guide is written specifically for **AI Coding Agents** (such as Antigravity, Codex, Cursor, OpenCode, etc.) to safely inspect the local environment, install dependencies, build offline WebGL previews, and verify tests with zero guesswork.

---

## 1. For Humans: Copy & Send to Your Agent

Paste this prompt directly to any local AI agent with terminal access:

```text
Please read docs/AGENT_INSTALL_EN.md in this repository and follow its steps to install, build, and verify Hajimi Project locally:
1. Check Node.js (>= 20), npm, and free disk space, then report briefly;
2. Run npm ci, npm run build, and npm test to verify everything passes;
3. Give me the local path to dist/Hajimi.html and ask if I want you to start npm run dev for live preview;
4. Do not modify blender/ project files, switch Git branches, or commit/push automatically.
```

---

## 2. For Agents: Standard Execution Steps

> **No Blender or Git LFS required**: The repository already includes exported scene bundles (`src/generated/hajimi.json` and `src/generated/siroino.json`), 2D reference art, 16 voice lines, and 30 VRMA motion clips so frontend builds and tests work out of the box.

### Step 0 · Preflight Check

```sh
node -v    # Requires Node.js >= 20
npm -v     # Requires npm >= 10
df -h .    # Recommend >= 500 MB free space (node_modules + offline dist builds)
```

If the repository has not been cloned yet:

```sh
git clone https://github.com/Younai2021/HajimiProject.git
cd HajimiProject
```

### Step 1 · Install Dependencies

```sh
npm ci
```

### Step 2 · Build Standalone Offline WebGL Pages

```sh
npm run build
```

This generates self-contained offline HTML viewers under `dist/` (no local server needed):

| Output | Purpose |
| --- | --- |
| `dist/Hajimi.html` | Main interactive viewer (30 VRMA motions, 25 expressions, voice lip-sync, press `T` to toggle body/costume) |
| `dist/Hajimi-Body.html` | v0.12 mannequin-fitted base body viewer |
| `dist/Hajimi-Siroino.html` | Side-by-side T-pose comparison (original Siroino PC vs. v0.12 mannequin fit) |
| `dist/Hajimi-Temples.html` | Close-up view for bangs and temple hair locks |
| `dist/Hajimi-Expressions.html` | Showcase for all 25 real-time blended facial expressions |

### Step 3 · Run Verification Tests

```sh
npm test
```

> Note: `tests/viewer.test.mjs` validates the generated `dist/Hajimi.html`, so always run `npm run build` before `npm test`.

### Step 4 · Start Local Dev Server (Optional)

For faster local iteration with on-demand asset loading:

```sh
npm run dev
# Serves on http://127.0.0.1:5173
```

---

## 3. For Agents: Blender Sync Commands (Only When Editing `.blend` Files)

Run these only if Blender 5.x is installed locally and the user explicitly edited `blender/*.blend`:

```sh
npm run body          # Export v0.12 base body from blender/Hajimi-Base.blend and rebuild web pages
npm run body:check    # Verify neck seam, self-intersection, and foot contact across 32 motions
npm run blender       # Export head & legacy costume from blender/Hajimi.blend and rebuild web pages
npm run blender:check # Check sync consistency between Blender master and web JSON export
```

---

## 4. For Agents: Safety Guardrails

- **Protect authoring files**: Never run `blender:create`, `body:create`, or overwrite `blender/*.blend` unless explicitly asked.
- **Detached local Git directory**: If `.hajimi.git/` is present, use `./scripts/git-local` for Git inspection instead of bare `git`. Do not switch branches, commit, or push without user approval.
- **License & compliance**: This repository is licensed under the **MIT + NO CLAUDE License (MITNC-1.0)** (see [LICENSE](../LICENSE)). Third-party assets retain their own terms listed in [REFERENCES_EN.md](REFERENCES_EN.md).

---

## 5. Interactive Controls Quick Reference

| Key / Input | Action |
| --- | --- |
| Drag / `Shift` + Drag / Scroll | Orbit camera / Pan / Zoom |
| `F` / `H` / `T` | Toggle full-body & close-up / Forehead hair toggle / Body & costume toggle |
| `L` / `V` / `P` / `R` | Motion library (30 VRMA) / Voice playback / Pause pose / Reset view |
| `1`–`9` | Preset camera angles (Front, Right 90°, Back, ±45°, Left 90°, ±135°, Top) |
| `I` / `W` / `B` / `G` / `U` / `D` / `A` | Starlight point / Wave / Bow / Walk / Look up / Look down / A-pose |
| `S` / `Shift + S` | Save HD screenshot / Export transparent PNG |
