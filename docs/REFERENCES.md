# 📚 素材来源与技术参考（References）

<p>
  <strong>中文</strong> · <a href="REFERENCES_EN.md">English</a> · <a href="../README.md">← 返回 README</a>
</p>

本文档记录 **Hajimi Project** 在 3D 素体建模、动作映射、头发物理研究与前端渲染中所参考和使用的第三方素材、开源组件及对应授权说明。

---

## 1. 3D 素体、动作与头发素材参考

| 类别 | 素材 / 项目名称 | 来源链接 | 在本项目中的用途 | 授权与分发说明 |
| --- | --- | --- | --- | --- |
| **3D 素体** | **SiroinoSotai 1.0**（Siroino Works） | [BOOTH #8268676](https://booth.pm/ja/items/8268676) | v0.11 原模与 v0.12 人台拟合素体来源（8,421 顶点 / 60 骨骼 / 99 形态键）；亦用于手足弯曲参考 | Blender 模型本体按 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 提供（标志与第三方插件除外） |
| **人体截面参考** | **Human Base Meshes Bundle v1.4.1**（Blender Studio） | [Blender Demo Files](https://www.blender.org/download/demo-files/#assets) | `GEO-body_female_stylized` 用于早期素体腿部 65 层截面轮廓采样 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| **脸部基础预设** | **VRoid Preset_Tx**（Rosen church） | [BOOTH #7169928](https://booth.pm/en/items/7169928) | 脸部基础拓扑与早期衍生素体来源，详见 [assets/VRoid/README.md](../assets/VRoid/README.md) | 原作者标注 `personalNonProfit`、`creditNotation=required`、`allowRedistribution=false`；原始预设仅留本机不入库 |
| **VRMA 动作库** | **Shapeweld VRM Animations** | [shapeweld.com/tools/vrm-animations](https://shapeweld.com/tools/vrm-animations) | 30 段标准 VRMA 动作（待机、问候、反应、舞蹈、移动），本地索引见 [catalog.json](../assets/Shapeweld/catalog.json) | 遵循 Shapeweld 原始发布条款 |
| **尾巴动态** | **VRMC_springBone 1.0** | [VRM 规范](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_springBone-1.0/README.md) | 参考惯性、阻尼及固定段长的思路。网页端沿原尾巴网格建立 24 段角弹簧链，见 [pcTail.ts](../src/pcTail.ts) | 仅作技术参考，未引入外部尾巴模型、代码或动画文件 |
| **尾巴动作参考** | Natural Idle、Quick Flick、Lift and Relax | 项目提供的背面 GIF | [tailGuides.ts](../src/tailGuides.ts) 记录摆动轮廓和节奏，按原尾长估算前后深度，补齐回程。炸毛由 [tailCoat.ts](../src/tailCoat.ts) 和尾巴控制器单独生成 | 网页运行时无需加载参考 GIF |
| **头发弹簧样本** | **madjin/vrm-samples（VRoid Beta）** | [GitHub vroid/beta](https://github.com/madjin/vrm-samples/tree/master/vroid/beta) | 5 个完整 VRM 样本（Sendagaya Shino、Victoria Rubin、Vivi、Vita、HairSample Female）与 69 组弹簧参数对照，见 [hair-study.html](hair-study.html) 与 [hair-springs.csv](hair-springs.csv) | 5 份 VRM 元数据标注 CC0；另见 [pixiv 样本说明](https://vroid.pixiv.help/hc/en-us/articles/4402614652569) |
| **头发权重参考** | **Hairstyles100 Free3**（kita atelier） | [BOOTH #9092204](https://booth.pm/ja/items/9092204) | HD001 / HD023 / HD078 骨骼与末梢权重过渡研究（用于设计 36 条卷发导向链），详见 [assets/HairReferences/README.md](../assets/HairReferences/README.md) | 禁止将发型作为独立素材再分发；原件仅保留在本机研究，不入库 |
| **长发轮廓参考** | **Aurora Hair 0.4c**（SweetCloud_3D） | [BOOTH #6769565](https://booth.pm/ja/items/6769565) | 长卷发分束与双侧波浪蓬松度参考，详见 [assets/HairReferences/README.md](../assets/HairReferences/README.md) | 免费版仅供非营利用途；原件仅保留在本机研究，不入库 |

---

## 2. 核心渲染引擎与前端依赖

| 组件 | 版本 | 来源链接 | 用途 | 开源协议 |
| --- | --- | --- | --- | --- |
| **Three.js** | `0.174.0` | [threejs.org](https://threejs.org/) | WebGL 3D 场景渲染、骨骼蒙皮、形态键与相机控制 | MIT |
| **@pixiv/three-vrm-materials-mtoon** | `3.7.0` | [pixiv/three-vrm](https://github.com/pixiv/three-vrm) | 二次元 MToon 赛璐璐着色与描边材质支持 | MIT |
| **fflate** | `0.8.3` | [101arrowz/fflate](https://github.com/101arrowz/fflate) | 网页端即时解压场景网格与内嵌 VRMA 动作数据 | MIT |
| **Vite / esbuild / TypeScript** | `6.4` / `0.25` / `5.9` | [vite.dev](https://vite.dev/) · [esbuild.github.io](https://esbuild.github.io/) | 本地开发服务器、类型检查与单文件离线 HTML 打包 | MIT / Apache-2.0 |

---

## 3. 项目内文档与研究资料

| 文档 | 说明 |
| --- | --- |
| [CHARACTER.md](CHARACTER.md) | 哈基米人物角色卡（性格设定、人际关系、互动指南，立绘源自 [ZipZipPipe](https://www.pixiv.net/users/18604994)，人设参考 [Bilibili](https://b23.tv/oMOp0OG)） |
| [assets/BodyHD/README.md](../assets/BodyHD/README.md) | v0.9–v0.12 素体精修、Siroino 迁移与人台拟合详细测量记录 |
| [assets/VRoid/README.md](../assets/VRoid/README.md) | VRoid 预设来源、装配方式与 SHA-256 校验记录 |
| [assets/HairReferences/README.md](../assets/HairReferences/README.md) | 头发弹簧库、BOOTH FBX 骨骼位移检验与条款说明 |
| [docs/hair-study.html](hair-study.html) | 交互式头发结构与 69 组弹簧链参数对照页 |

---

## 4. 本地原始素材校验

下载留存在本机的压缩包与第三方原件不进入 Git 仓库，可在项目根目录通过以下命令核验完整性：

```sh
(cd assets && shasum -a 256 -c SHA256SUMS)
(cd assets/HairReferences && shasum -a 256 -c SHA256SUMS && shasum -a 256 -c BOOTH/SHA256SUMS)
```

> **授权边界提醒**：Blender Studio 人体素材、SiroinoSotai PC 模型本体及 VRoid Beta 样本按 CC0 1.0 提供，但 Hajimi 角色原画、VRoid 预设、BOOTH 发型参考与外部动作各自适用其原始条款，不可将 CC0 或本项目主协议直接套用于所有第三方素材。
