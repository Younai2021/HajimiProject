<p align="center">
  <img src="docs/banner.jpg" width="100%" alt="Hajimi Project" />
</p>

<h1 align="center">✨ Hajimi Project · 3D Character &amp; Offline WebGL Viewer</h1>

<p align="center">
  <a href="README.md">中文</a> · <strong>English</strong>
</p>

<p align="center">
  From 2D concept sheets to a stylized 3D character &amp; standalone offline WebGL viewer<br />
  Mannequin-Fitted Body · 25 Real-Time Expressions &amp; Cat-Ear Motion · 36 Curl Guide Chains · 30 VRMA Motions · Chinese Voice Lip-Sync
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-v0.12.1-7c6cf0?style=flat-square" alt="Version v0.12.1" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT_No_Claude_(MITNC--1.0)-d946ef?style=flat-square" alt="License: MIT No Claude (MITNC-1.0)" /></a>
  <img src="https://img.shields.io/badge/Three.js-0.174-4e54c8?style=flat-square&logo=threedotjs&logoColor=white" alt="Three.js 0.174" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" />
  <img src="https://img.shields.io/badge/Blender-5.3-e87d0d?style=flat-square&logo=blender&logoColor=white" alt="Blender 5.3" />
  <img src="https://img.shields.io/badge/Viewer-Offline_WebGL-6c5ce7?style=flat-square" alt="Offline WebGL" />
</p>

<p align="center">
  <a href="https://younai2021.github.io/HajimiProject/"><img src="https://img.shields.io/badge/Website-Live_Demo-6c5ce7?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Website · Live Demo" /></a>
  <a href="https://github.com/Younai2021/HajimiProject/releases/latest/download/Hajimi.html"><img src="https://img.shields.io/badge/Download-Hajimi.html-4e54c8?style=for-the-badge&logo=github&logoColor=white" alt="Download · Hajimi.html" /></a>
  <a href="docs/AGENT_INSTALL_EN.md"><img src="https://img.shields.io/badge/Agent_One--Click_Install-Guide-7c6cf0?style=for-the-badge&logo=robotframework&logoColor=white" alt="Agent One-Click Install" /></a>
</p>

<p align="center">
  <a href="#-community"><img src="https://img.shields.io/badge/QQ_Group-1132230051-12B7F5?style=for-the-badge&logo=tencentqq&logoColor=white" alt="QQ Group 1132230051" /></a>
  <a href="https://xhslink.com/o/5hjbB25gjoH"><img src="https://img.shields.io/badge/Xiaohongshu-Follow-FF2442?style=for-the-badge&logo=xiaohongshu&logoColor=white" alt="Xiaohongshu" /></a>
  <a href="https://b23.tv/FSiuHPf"><img src="https://img.shields.io/badge/Bilibili-Watch-FB7299?style=for-the-badge&logo=bilibili&logoColor=white" alt="Bilibili" /></a>
  <a href="https://discord.gg/H64fMbystc"><img src="https://img.shields.io/badge/Discord-Join-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Discord" /></a>
</p>

<p align="center">
  <a href="#-news">News</a> ·
  <a href="#-quick-start">Quick Start</a> ·
  <a href="#-highlights">Highlights</a> ·
  <a href="docs/CHARACTER_EN.md">Character Card</a> ·
  <a href="#-hajimi-ecosystem">Hajimi Ecosystem</a> ·
  <a href="#-community">Community</a> ·
  <a href="#-license">License</a> ·
  <a href="#-star-history">Star History</a>
</p>

<p align="center">
  <img src="docs/demo/ears.gif" width="32%" alt="Hajimi perks up her ears, tilts her head and winks" />
  <img src="docs/demo/orbit.gif" width="32%" alt="A full 360° view of Hajimi in her outfit" />
  <img src="docs/demo/wave.gif" width="32%" alt="Hajimi smiles and waves hello" />
</p>

---

## 📰 News

- **`2026-12-28` · `v0.12.1`** Online viewer, offline HTML downloads and automated release checks. Production files are kept separate from the public source tree.

- **`2026-12-27` · `v0.12.0`**: Completed 3-view mannequin-fitted `SiroinoSotai PC 1.0` body & shoulder calibration (8,421 vertices / 60 bones / 99 shape keys), verified with zero self-intersection across 4,634 frames of 32 motions.
- **`2026-12-27` · `v0.11–v0.12`**: Shipped **25 real-time blended expressions**, **dynamic cat-ear gestures**, and **36 hair curl guide chains** (267 segments) with refined bangs & temple locks.
- **`2026-12-26` · `v0.8–v0.9`**: Integrated **30 Shapeweld VRMA clips**, character-space spring hair physics, and **16 HachiMic Chinese voice clips** with syllable-level 3D lip-sync.

<details>
<summary>Earlier updates</summary>

- **`2026-12-26` · `v0.7`**: Embedded 8 lines × 2 styles (lively / soft) of pre-recorded voice takes with millisecond syllable articulation.
- **`2026-12-26` · `v0.6`**: Refined oblique top-down bangs clearance with a 747-viewpoint visibility sweep.

</details>

---

## ⚡ Quick Start

Open the viewer in a WebGL 2 browser. For offline use, save **Hajimi.html** from [Releases](https://github.com/Younai2021/HajimiProject/releases) and open it locally. The following steps are for building from source.

No Blender or Git LFS setup needed — copy the prompt below and send it to your **AI Coding Agent** (Antigravity, Codex, Cursor, OpenCode, etc.) to install, build, and verify everything automatically:

```text
Please read docs/AGENT_INSTALL_EN.md in this repository and deploy Hajimi Project locally:
1. Check Node.js (>= 20) and npm;
2. Run npm ci, npm run build, and npm test;
3. Give me the path to dist/Hajimi.html and start npm run dev if I want a live preview.
```

> Full execution steps, Blender sync commands, and interactive shortcuts live in the **[Agent One-Click Install Guide](docs/AGENT_INSTALL_EN.md)**.

---

## 🌟 Highlights

- **100% Vibe Coding**: Built end-to-end through AI-driven vibe coding using **GPT 6.3 Astra**, **Nanobanana 3**, and **Gemini Neon**.
- **Zero-Server Single-File Offline Viewer**: Bundled with Three.js + MToon + esbuild — double-click `dist/Hajimi.html` to run locally with no backend or internet access.
- **Lightweight Mannequin-Fitted Body (v0.12)**: Built on `SiroinoSotai PC 1.0` topology (8,421 vertices / 16,704 tris / 60 bones / 99 shape keys) with calibrated proportions across 4,634 verified frames.
- **25 Real-Time Expressions & Dynamic Cat Ears**: Blends brow, eyelid, mouth, blush, and HD iris rigs above 7 Blender base expressions, paired with single-ear flicks, perks, flatten, and mood-linked ear poses.
- **36 Curl Guide Chains Hair Simulation**: Extends the 11 primary spring chains with 36 individual curl guides (267 segments), integrated in character space so camera orbits never add spurious inertia.
- **30 Shapeweld VRMA Clips + Custom Poses**: Covers idle, greeting, reaction, dance, and locomotion plus star-point & A-pose with 0.5×–1.5× speed, pause scrubbing, and playlist playback.
- **Pre-Recorded Voice & 3D Lip-Sync**: Embeds 16 HachiMic Chinese takes (8 lines × lively / soft styles) with per-character millisecond timing driving lips, teeth, and tongue.
- **[Promo video toolkit](video/promo/README.md)** · Run `npm run promo` for a 60 fps sample. Combine a 3D presenter with timed WAV recordings or optional HachiMic narration and export animated captions separately.

---

## 🐾 Hajimi Ecosystem

| Category | Project | Repository | Description & Relationship |
| --- | --- | --- | --- |
| **Voice Studio** | **HachiMic (哈基麦)** | [Hajimi0721owo/HachiMic](https://github.com/Hajimi0721owo/HachiMic) | Local AI voice studio for AI agents; used to synthesize Hajimi Project's 16 preset Chinese voice clips |
| **Desktop Pet** | **HachiPet (哈基米桌宠)** | [Hajimi0721owo/HachiPet](https://github.com/Hajimi0721owo/HachiPet) | Cross-platform Hajimi desktop pet (macOS / Windows) with multiple skins and idle actions |
| **TTS Acceleration** | **qwen3-tts-turbo** | [Hajimi0721owo/qwen3-tts-turbo](https://github.com/Hajimi0721owo/qwen3-tts-turbo) | High-speed Qwen3-TTS voice cloning backend (candidate reference for future real-time voice chat) |
| **Companion Plugin** | **Hajimi Starlight** | [yuelenghan/hajimi-starlight](https://github.com/yuelenghan/hajimi-starlight) | Live AI coding companion pet & Starlight theme plugin for Google Antigravity — 6 personas, 14 hook animations, context/quota telemetry, macOS overlay + MCP stage |
| **Character Lore** | **Hajimi Community Persona** | [Bilibili · b23.tv/oMOp0OG](https://b23.tv/oMOp0OG) | Community personality, habits, and sibling lore reference for Hajimi / Gemini catgirl (see **[Character Card](docs/CHARACTER_EN.md)**) |
| **Illustration Source** | **ZipZipPipe** | [Pixiv · users/18604994](https://www.pixiv.net/users/18604994) | Original character illustration source for Hajimi / Gemini-tan |

> For the complete list of 3D base meshes, VRoid presets, Shapeweld animations, hair study references, rendering libraries, and their respective licenses, see **[docs/REFERENCES_EN.md](docs/REFERENCES_EN.md)**.

---

## 💬 Community

| Channel | Link / ID | Notes |
| --- | --- | --- |
| **QQ Group** | `1132230051` | Daily chat, viewer feedback, and community collaboration |
| **Xiaohongshu (RED)** | [Visit Profile](https://xhslink.com/o/5hjbB25gjoH) | Dev logs, renders, and character progress updates |
| **Bilibili** | [Visit Channel](https://b23.tv/FSiuHPf) | Demo videos, showcases, and live animation clips |
| **Discord** | [Join Discord Server](https://discord.gg/H64fMbystc) | International discussion, animation, and technical Q&A |

---

## 📜 License

Original code and documentation in this repository are released under the **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)** (`SPDX-License-Identifier: LicenseRef-MITNC-1.0`).

> Third-party 3D assets, VRoid presets, BOOTH hair studies, and motion clips remain subject to their respective original licenses; see **[docs/REFERENCES_EN.md](docs/REFERENCES_EN.md)** for full details.

---

## ⭐ Star History

<p align="center">
  <a href="https://www.star-history.com/#Younai2021/HajimiProject&Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Younai2021/HajimiProject&type=Date&theme=dark" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Younai2021/HajimiProject&type=Date" />
      <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Younai2021/HajimiProject&type=Date" />
    </picture>
  </a>
</p>
