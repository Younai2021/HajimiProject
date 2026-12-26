# Hajimi 素体精修与迁移试验

日常换装、配音和完整动作库使用 [v0.9 主网页](../../dist/Hajimi.html)。对比身体轮廓时先看[三版静态对照](../../dist/Hajimi-Siroino-Comparison.png)，再按下表选择相应的动作预览。

| 版本 | 身体与绑定 | 对照入口 |
| --- | --- | --- |
| A · v0.8 基线 | 已分离服装的 VRoid 衍生网格，原 48 根骨骼 | A 是两组动作对比共同的旧版 |
| B · v0.9 主线 | 沿用 A 的网格拓扑，局部改形，原骨架扩展至 60 根 | [A 与 B 的动作对比](../../dist/Hajimi-HD-Compare.mp4) · [几何对比](../../dist/Hajimi-HD-Geometry.png) |
| C · Siroino 迁移试验 | 直接使用 SiroinoSotai PC 身体和原生骨架，独立适配 Hajimi 头部和尾巴 | [A 与 C 的六动作同步预览](../../dist/Hajimi-Siroino.html) |

## B · 保留原拓扑的精修

[主工程](../../blender/Hajimi.blend) 保留分件服装和原 600 帧时间线。[独立素体](../../blender/Hajimi-Base.blend) 单独保存自然腰线和赤足形态。网页上的 30 段 [Shapeweld 动作](../Shapeweld/catalog.json) 由播放器实时映射，独立于 Blender 时间线。

- **腿部轮廓**　[截面采样](../../blender/hd_sections.py) 从 Blender Studio 的 `GEO-body_female_stylized` 提取 65 个高度、每层 24 个方向的半径。按 Hajimi 的踝、腿肚、膝和大腿围度归一化，分区混合到原网格。衣物覆盖处保留原有贴合面。
- **身体与关节**　[局部造型](../../blender/hd_figure.py) 调整锁骨、肩胛、腰腹、肘腕、髌骨和踝部。两侧 `KneeFlex` 和 `HipFlex` 分别在屈膝 20° 至 95°、屈髋 25° 至 90° 之间渐进生效。极深屈曲、交叉肢体或快速切换姿势仍可能发生局部穿插。
- **指节与前掌**　[参考曲线](../../blender/hd_siroino.py) 取自 SiroinoSotai PC 左手五指的末节位置、半径与权重，以及前掌的弯曲位置与权重。[绑定脚本](../../blender/hd_bind.py) 将其映射到 Hajimi 左右两侧，新增十根指尖骨、两根前掌骨。[网页动作控制](../../src/hdRig.ts) 分别处理三节手指和腕部角度。赤足时按足底蒙皮计算接地，厚底鞋模式固定前掌。
- **UV 与明暗**　保留原 `VRoid` 图层供核对。当前使用的 `Hajimi HD` 图层补展手部和小腿原本面积为零的 18,400 个三角面，并重展 64 个异常腕部三角面。[网页材质](../../src/hdSkin.ts) 分别处理着装与素体检查时的明暗。比较轮廓时要留意不同着色对凹凸感的影响。

## C · 原网格迁移

[独立 Blender 工程](../../blender/Hajimi-Siroino.blend) 使用 `SiroinoSotai_PC` 的 8,421 个控制点、16,704 个三角面和原有 60 根身体骨骼。它与 B 的骨骼数量相同，名称、层级和静止姿态各自独立。头部、头发、猫耳、饰品及尾巴保留 Hajimi 的辅助骨架，头和尾分别跟随 Siroino 的 `Head` 与 `Hips`。

首次迁移版见 [归档](../../versions/siroino-initial/Hajimi-Siroino.html) 和三版静态对照。当前版参考 [mannequin](../../mannequin/) 中的正背面轮廓和斜侧图调整关节与身材，保留原网格、权重和形态键。见 [比例校准图](../../dist/Hajimi-Mannequin.png)。以不含发型和猫耳的 163.3 cm 高度为基准，离地 85 cm 处外宽由 25.7 cm 增到 30.6 cm，108.3 cm 处腰宽由 16.7 cm 增到 17.0 cm。斜侧图带有转角，厚度为估算。脚长约 20.2 cm，踝轴高 10.4 cm，膝轴高 52.2 cm，肩旋转中心高 127.3 cm。展示采用中性灰模，Blender 中的一级细分可关闭查看原始布线。

时间线共 584 帧，每秒 24 帧，包含自然站立、挥手、原地走、坐下、鞠躬与嘻哈。六段动作用于比较动作迁移效果。C 尚未适配主线七件衣物及完整 30 段动作，原模型指尖也存在局部自交。修改 C 不会同步到 B。

## 素材来源

| 素材 | 项目内文件 | 用途 |
| --- | --- | --- |
| [Blender Studio Human Base Meshes v1.4.1](https://www.blender.org/download/demo-files/#assets) | [官方压缩包](./human-base-meshes-bundle-v1.4.1.zip) | B 的腿部截面 |
| [Siroino Works · SiroinoSotai 1.0](https://booth.pm/ja/items/8268676) | [用户下载的压缩包](../SiroinoSotai_1.0.zip) | B 的手足参数，C 的身体网格和骨架 |
| [Rosen church · VRoid 预设](../VRoid/README.md) | [VRoid 工程](../VRoid/Hajimi.vroid) | A、B 的身体来源及三版共用的脸部基础 |

Blender Studio 人体素材和 SiroinoSotai PC 的 Blender 模型按 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 提供。Siroino 标志与第三方插件不在该授权范围内。Hajimi 的角色原画、VRoid 预设及动作另有来源，不能将两套参考素材的授权套用于整个项目。

## 2026-12-26 保存点

校准版的六个动作已烘焙，网页保留旧版 A 和校准版 C 的同步对比。静态三版图中 C 为首次迁移。检查帧数为 584。后续优先检查肩臂、屈肘、指尖和髋部的局部自交，再做独立衣物适配。新增人台图只指导身体，头部、发型、耳朵和尾巴来自 Hajimi。网页呈现未细分的控制网格。

脚本在 [blender/migration](../../blender/migration/) 下。用 Blender 后台模式禁用自动执行，依次对 Siroino 原件运行 fit.py，对拟合文件运行 mannequin.py，再对 Hajimi-Base.blend 运行 join.py。前两步在双短横后传入新的输出路径，第三步依次传入校准文件与新的成品路径。对成品运行 export.py 并指定临时 JSON 输出路径，从项目根目录使用 node blender/migration/build.cjs 加该 JSON 路径和新网页路径构建预览。
