# Hajimi 的 VRoid 素体

项目以 Hajimi.blend（本地 `../../blender/Hajimi.blend`） 为主模型。这里保存素体的来源、可回到 VRoid Studio 调整的预设，以及用于 Blender 初次建模的中间文件。打开 [主网页](https://younai2021.github.io/HajimiProject/) 可以直接查看完整角色。

| 文件 | 用途 |
| --- | --- |
| `Preset_Tx.vroid` | Rosen church 的原始预设，保留原文件。工程记录为 VRoid Studio 2.1.6，基础模型 N00、变体 F00。 |
| `Preset_Tx.jpg` | 原始工程内的预览图。 |
| `Hajimi.vroid` | 在 VRoid Studio 2.18.1 中调整眼型、眼距、眉形和下颌后的素体工程。 |
| `Hajimi.vrm` | 从素体工程导出的 VRM 1.0，由 `blender/vroid.py` 读取。 |

## 角色如何装配

Blender 取用素体的脸部、耳廓、躯干、手臂、手掌、手指、腰胯、双腿和足部。肩线、腰胯和足部在同一个 Body 网格上焊接。衣物和鞋袜位于独立集合，与素体共用同一套骨架。v0.9 保留原有 48 根骨骼，新增 10 根手指末节骨和 2 根前掌骨，合计 60 根。详见[素体精修与迁移记录](../BodyHD/README.md)。

独立素体（本地 `../../blender/Hajimi-Base.blend`） 已移除所有服装和鞋袜，并应用了自然腰线与赤足形态。眼眶、眼睑、虹膜、口腔、头发、猫耳、服装、鞋和星饰在角色工程中另行制作。原始整人和 VRoid 骨架都不会作为第二个角色加载。

`Hajimi.vroid` 和 `Hajimi.vrm` 只包含基础造型。角色在 Blender 里的改动不会自动同步回 VRoid。修改成品后，保存主工程并从项目根目录执行 `npm run blender`。

## 来源与文件说明

- [Rosen church 的发布页及作者条款](https://booth.pm/en/items/7169928)
- [原作者公开的英文素材包](https://drive.google.com/drive/folders/1zAf7TdE4QPW92c3q-D5qav7k2lMoD9hI)
- [原始预设](https://drive.google.com/file/d/1OHOuYBNLmH87FnP0UvyJsVxlY3u8YfkV/view?usp=drivesdk)

本地 VRM 的导出元数据记录作者为 Rosen church，标记为 `onlyAuthor`、`personalNonProfit`、`creditNotation=required`、`allowRedistribution=false`、`allowModification`，另保留原作者发布页链接。原始预设的使用条件见作者发布页。项目的角色参考图保留在 `hajimi card/`。

## SHA-256

```text
a6e418c8aa8140ee8b9284a9c09e126614f4f392708fa64f45806473e05e484d  Preset_Tx.vroid
865cf5a72454950a0c7fb01254662e87676f0d81d7651ba93634291279aa7151  Hajimi.vroid
90098006efd58748fb3c30d2ad4f52d8a4f783328da5f2d387214f3c50f3f906  Hajimi.vrm
```
