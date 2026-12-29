# 📚 Asset Sources & Technical References

<p>
  <a href="REFERENCES.md">中文</a> · <strong>English</strong> · <a href="../README_EN.md">← Back to README</a>
</p>

This document lists the third-party 3D assets, motion libraries, hair physics studies, and core rendering libraries referenced or used by **Hajimi Project**, together with their licensing boundaries.

---

## 1. 3D Base Meshes, Motions & Hair Study References

| Category | Asset / Project | Source | Role in Hajimi Project | License & Distribution Notes |
| --- | --- | --- | --- | --- |
| **3D Base Body** | **SiroinoSotai 1.0** (Siroino Works) | [BOOTH #8268676](https://booth.pm/ja/items/8268676) | Source body mesh for v0.11 native and v0.12 mannequin fit (8,421 vertices / 60 bones / 99 shape keys); hand & foot bending curves | Blender model provided under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (excluding brand logo & third-party plugins) |
| **Anatomy Cross-Sections** | **Human Base Meshes Bundle v1.4.1** (Blender Studio) | [Blender Demo Files](https://www.blender.org/download/demo-files/#assets) | `GEO-body_female_stylized` sampled across 65 leg cross-sections during body refinement | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| **Facial Base Preset** | **VRoid Preset_Tx** (Rosen church) | [BOOTH #7169928](https://booth.pm/en/items/7169928) | Base facial topology and earlier derived body; see [assets/VRoid/README.md](../assets/VRoid/README.md) | `personalNonProfit`, `creditNotation=required`, `allowRedistribution=false`; original preset stays local only |
| **VRMA Motion Library** | **Shapeweld VRM Animations** | [shapeweld.com/tools/vrm-animations](https://shapeweld.com/tools/vrm-animations) | 30 standard VRMA clips (idle, greeting, reaction, dance, locomotion); indexed in [catalog.json](../assets/Shapeweld/catalog.json) | Subject to Shapeweld's original distribution terms |
| **Tail dynamics** | **VRMC_springBone 1.0** | [VRM specification](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_springBone-1.0/README.md) | Inertia, damping and fixed link lengths informed the 24 angular springs in [pcTail.ts](../src/pcTail.ts) | Conceptual reference only. The viewer uses the original mesh and custom motion code. |
| **Tail motion references** | Natural Idle, Quick Flick, Lift and Relax | Rear-view GIFs supplied with the project | [tailGuides.ts](../src/tailGuides.ts) traces the timing and silhouettes, estimates depth from the original length and adds a return to rest. The tail controller and [tailCoat.ts](../src/tailCoat.ts) generate the startle response separately. | The viewer runs without the reference GIFs. |
| **Hair Spring Samples** | **madjin/vrm-samples (VRoid Beta)** | [GitHub vroid/beta](https://github.com/madjin/vrm-samples/tree/master/vroid/beta) | 5 VRM reference samples & 69 spring-chain parameters compared in [hair-study.html](hair-study.html) and [hair-springs.csv](hair-springs.csv) | Metadata marked CC0; see [pixiv sample terms](https://vroid.pixiv.help/hc/en-us/articles/4402614652569) |
| **Hair Rigging Study** | **Hairstyles100 Free3** (kita atelier) | [BOOTH #9092204](https://booth.pm/ja/items/9092204) | Bone chain & tip-weight study (HD001 / HD023 / HD078) informing Hajimi's 36 curl guide chains; see [assets/HairReferences/README.md](../assets/HairReferences/README.md) | Redistribution of standalone hair assets prohibited; kept locally for study only |
| **Long Hair Silhouette Study** | **Aurora Hair 0.4c** (SweetCloud_3D) | [BOOTH #6769565](https://booth.pm/ja/items/6769565) | Study reference for twin wavy lock grouping and volume; see [assets/HairReferences/README.md](../assets/HairReferences/README.md) | Free edition is non-commercial only; kept locally for study only |

---

## 2. Core Rendering Engine & Frontend Stack

| Library | Version | Link | Purpose | License |
| --- | --- | --- | --- | --- |
| **Three.js** | `0.174.0` | [threejs.org](https://threejs.org/) | WebGL 3D rendering, skeletal skinning, morph targets, and orbit controls | MIT |
| **@pixiv/three-vrm-materials-mtoon** | `3.7.0` | [pixiv/three-vrm](https://github.com/pixiv/three-vrm) | Anime-style MToon cel shading and outlines | MIT |
| **fflate** | `0.8.3` | [101arrowz/fflate](https://github.com/101arrowz/fflate) | On-demand browser decompression for geometry buffers and embedded VRMA clips | MIT |
| **Vite / esbuild / TypeScript** | `6.4` / `0.25` / `5.9` | [vite.dev](https://vite.dev/) · [esbuild.github.io](https://esbuild.github.io/) | Local dev server, type checking, and standalone single-file HTML bundling | MIT / Apache-2.0 |

---

## 3. Internal Project Documentation

| Document | Description |
| --- | --- |
| [CHARACTER_EN.md](CHARACTER_EN.md) | Hajimi Character Card (personality, relationships, interaction guide; illustration by [ZipZipPipe](https://www.pixiv.net/users/18604994), lore ref [Bilibili](https://b23.tv/oMOp0OG)) |
| [assets/BodyHD/README.md](../assets/BodyHD/README.md) | v0.9–v0.12 body refinement, Siroino migration, and mannequin-fit measurements |
| [assets/VRoid/README.md](../assets/VRoid/README.md) | VRoid preset provenance, assembly workflow, and SHA-256 checksums |
| [assets/HairReferences/README.md](../assets/HairReferences/README.md) | Hair spring dataset, BOOTH FBX bone displacement checks, and terms |
| [docs/hair-study.html](hair-study.html) | Interactive comparison page for hair structures and 69 spring chains |

---

## 4. Local Asset Checksum Verification

Downloaded third-party archives and authoring files remain local (not committed to Git). Verify integrity from the repository root with:

```sh
(cd assets && shasum -a 256 -c SHA256SUMS)
(cd assets/HairReferences && shasum -a 256 -c SHA256SUMS && shasum -a 256 -c BOOTH/SHA256SUMS)
```

> **Licensing Scope Notice**: While Blender Studio's base meshes, the SiroinoSotai PC Blender mesh, and the VRoid Beta samples are distributed under CC0 1.0, Hajimi's 2D character artwork, VRoid preset derivatives, BOOTH hair references, and external motion clips remain governed by their original terms and cannot be relicensed under CC0 or MITNC-1.0.
