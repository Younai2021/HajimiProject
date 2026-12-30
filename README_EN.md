<p align="center">
  <img src="docs/banner.jpg" width="100%" alt="Hajimi Project" />
</p>

<h1 align="center">✨ Hajimi Project · 3D Character &amp; WebGL Viewer</h1>

<p align="center">
  <a href="README.md">中文</a> · <strong>English</strong>
</p>

<p align="center">
  From 2D concept sheets to a stylized 3D character &amp; interactive WebGL viewer<br />
  Mannequin-Fitted Body · 55 Real-Time Expressions &amp; Cat-Ear Motion · 36 Curl Guide Chains · 30 VRMA Motions · Chinese Voice Lip-Sync
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-v0.21.0-7c6cf0?style=flat-square" alt="Version v0.21.0" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT_No_Claude_(MITNC--1.0)-d946ef?style=flat-square" alt="License: MIT No Claude (MITNC-1.0)" /></a>
  <img src="https://img.shields.io/badge/Three.js-0.174-4e54c8?style=flat-square&logo=threedotjs&logoColor=white" alt="Three.js 0.174" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" />
  <img src="https://img.shields.io/badge/Blender-5.3-e87d0d?style=flat-square&logo=blender&logoColor=white" alt="Blender 5.3" />
  <img src="https://img.shields.io/badge/Viewer-WebGL_2-6c5ce7?style=flat-square" alt="WebGL 2" />
</p>

<p align="center">
  <a href="https://younai2021.github.io/HajimiProject/?lang=en"><img src="docs/website-en.svg" alt="Project Website" /></a>
  <a href="https://github.com/Younai2021/HajimiProject/releases/latest/download/Hajimi-macOS-arm64.dmg"><img src="docs/download.svg" alt="Download · macOS (Apple Silicon) DMG" /></a>
  <a href="docs/AGENT_INSTALL_EN.md"><img src="https://img.shields.io/badge/Agent_One--Click_Install-Guide-7c6cf0?style=for-the-badge&logo=robotframework&logoColor=white" alt="Agent One-Click Install" /></a>
</p>

<p align="center">
  <a href="#-community"><img src="https://img.shields.io/badge/QQ_Group-1132230051-12B7F5?style=for-the-badge&logo=tencentqq&logoColor=white" alt="QQ Group 1132230051" /></a>
  <a href="https://xhslink.com/o/5hjbB25gjoH"><img src="https://img.shields.io/badge/Xiaohongshu-Follow-FF2442?style=for-the-badge&logo=xiaohongshu&logoColor=white" alt="Xiaohongshu" /></a>
  <a href="https://b23.tv/FSiuHPf"><img src="https://img.shields.io/badge/Bilibili-Watch-FB7299?style=for-the-badge&logo=bilibili&logoColor=white" alt="Bilibili" /></a>
  <a href="https://discord.gg/H64fMbystc"><img src="https://img.shields.io/badge/Discord-Join-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Discord" /></a>
  <a href="https://studio.tripo3d.ai/zh/profile/louhgfdmhwiob5zks3wa"><img src="https://img.shields.io/badge/Tripo_3D-Profile-F59E0B?style=for-the-badge" alt="Tripo 3D" /></a>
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

<p align="center">
  <strong>✨ More AI Characters · 3D Turntables</strong> · GPT-tan · Claude-tan · DeepSeek-tan (<a href="https://studio.tripo3d.ai/zh/profile/louhgfdmhwiob5zks3wa">Tripo 3D Profile</a>)
</p>

<p align="center">
  <img src="docs/demo/gpt-orbit.gif" width="32%" alt="360° 3D turntable of GPT-tan" />
  <img src="docs/demo/claude-orbit.gif" width="32%" alt="360° 3D turntable of Claude-tan" />
  <img src="docs/demo/deepseek-orbit.gif" width="32%" alt="360° 3D turntable of DeepSeek-tan" />
</p>

---

## 📰 News

- **2026-12-30** · [**v0.21.0**](docs/releases/v0.21.0.md) · [Interaction mode](docs/交互模式升级清单.md) now supports 14 touch regions and 50 gestures. This update adds 80 lines recorded in two styles each and 22 touch sound effects. Open Settings to preview gestures, play sounds, or read the character profile. The model also has updated hair, hands, clothing, and tail motion.
- **2026-12-29** · [**v0.20.0**](docs/releases/v0.20.0.md) · The first [macOS preview](desktop/README.md) pairs the offline viewer with a desktop companion and focus timer. Try five companion modes, blendable emotions, voiced reactions, VRMA import and local face and body tracking (Beta).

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

Visit the [project website](https://younai2021.github.io/HajimiProject/?lang=en) for feature previews and installation instructions. To use the full 3D viewer, download the macOS app or build it locally from source.

No Blender or Git LFS setup needed — copy the prompt below and send it to your **AI Coding Agent** (Antigravity, Codex, Cursor, OpenCode, etc.) to install, build, and verify everything automatically:

```text
Please read docs/AGENT_INSTALL_EN.md in this repository and deploy Hajimi Project locally:
1. Check Node.js (>= 20) and npm;
2. Run npm ci, npm run build, and npm test;
3. Share the path to dist/Hajimi.html. Start npm run dev if live reload is needed.
```

> Full execution steps, Blender sync commands, and interactive shortcuts live in the **[Agent One-Click Install Guide](docs/AGENT_INSTALL_EN.md)**.

**Apple Silicon · macOS 13+**  [Download the DMG](https://github.com/Younai2021/HajimiProject/releases/latest/download/Hajimi-macOS-arm64.dmg) and drag Hajimi into Applications. This preview is ad hoc signed and has not been notarized by Apple.

On macOS, run `npm run pet` to build and launch the [Hajimi app](desktop/README.md). It opens the full offline viewer. Click 桌宠模式 in the title bar or close the window to switch to the desktop companion. Click the Dock icon to return to the viewer. Right-click the companion or click the menu bar cat to choose a mouse interaction, start a focus timer, or set break reminders.

---

## 🌟 Highlights

- **100% Vibe Coding**: Built end-to-end through AI-driven vibe coding using **GPT 6.3 Astra**, **Nanobanana 3**, and **Gemini Neon**.
- **Face and body tracking (面捕, Beta)** opens a dedicated head-and-shoulders view. Open a local build of `dist/Hajimi.html` in Chrome or use HTTPS or localhost. Allow camera access and face the camera with a relaxed expression. Enable finger, hand, upper-body or full-body tracking in 设置. Use 校准 to recalibrate or Esc to exit. The browser processes video locally without microphone access. Switching tabs stops the camera.
- **Lightweight Mannequin-Fitted Body (v0.12)**: Built on `SiroinoSotai PC 1.0` topology (8,421 vertices / 16,704 tris / 60 bones / 99 shape keys) with calibrated proportions across 4,634 verified frames.
- **55 expressions and 22 animated emotions** · The brows, eyelids, mouth, blush, irises and ears respond together.
- **36 Curl Guide Chains Hair Simulation**: Extends the 11 primary spring chains with 36 individual curl guides (267 segments), integrated in character space so camera orbits never add spurious inertia.
- **30 Shapeweld VRMA clips and custom poses** · Browse idle, greeting, reaction, dance, and locomotion clips, plus star-point and A-pose. Playback supports 0.5×–1.5× speed, paused scrubbing, and playlists. All 14 greetings and reactions have timed expressions with ear, tail, and forelock movements where appropriate. Toggle 表情联动 to compare. Manual expressions take priority until you return to 微笑. Enable 动作声音 to hear a fixed HachiMic recording for each of the 14 clips. Loops play sound on the first pass only. Select the clip again to hear it again.
- **Recorded dialogue and 3D lip sync** · Choose from 124 lines and 220 voice takes. Speech drives the lips, teeth and tongue.
- **Interaction mode** · Tap any of 14 regions to see a response. Try the hair clip followed by the palm. Open settings to preview 50 gestures, audition 22 new sound effects, and adjust speech and effect volumes separately.
- **[Promo video toolkit](video/promo/README.md)** · Run `npm run promo` for a 60 fps sample. Combine a 3D presenter with timed WAV recordings or optional HachiMic narration and export animated captions separately.
- **[Singing pipeline](singing/README.md)** · Start with `npm run sing -- init music_demo/demo` for separation, local or GPU voice conversion, vocal edits, mastering and lyric timing.

---

## 🐾 Hajimi Ecosystem

| Category | Project | Repository | Description & Relationship |
| --- | --- | --- | --- |
| **Voice Studio** | **HachiMic (哈基麦)** | [Hajimi0721owo/HachiMic](https://github.com/Hajimi0721owo/HachiMic) | Synthesizes Hajimi’s Chinese dialogue locally using the kimi preset |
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
| **Tripo 3D** | [Visit Tripo 3D Profile](https://studio.tripo3d.ai/zh/profile/louhgfdmhwiob5zks3wa) | 3D model showcase and creator profile |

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
