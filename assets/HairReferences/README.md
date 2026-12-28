# Hajimi 头发参考库

这里保存本地研究用的原始文件，与角色工程和发布目录分开。可以直接打开[头发结构对照页](../../docs/hair-study.html)，也可以查看[69 组弹簧数据](../../docs/hair-springs.csv)。

## VRoid 样本

5 个文件均为完整 VRM 模型。头发顶点和索引已与对照页用到的数据逐字节核对，也检查了蒙皮权重、关节属性和弹簧链根。可在本目录执行 `shasum -a 256 -c SHA256SUMS` 复核原件。

| 本地文件 | 头发弹簧组 | 建议观察 |
| --- | ---: | --- |
| Sendagaya Shino（本地 `VRoid/Sendagaya_Shino.vrm`） | 15 | 长发分层、发梢分段 |
| Victoria Rubin（本地 `VRoid/Victoria_Rubin.vrm`） | 13 | 马尾和贴脸发束的回弹差异 |
| Vivi（本地 `VRoid/Vivi.vrm`） | 19 | 双发髻旁的短发束 |
| Vita（本地 `VRoid/Vita.vrm`） | 15 | 头顶与两侧短发的轮廓 |
| HairSample Female（本地 `VRoid/HairSample_Female.vrm`） | 7 | 少量骨骼的双侧发束与刘海 |

原件来自 [madjin/vrm-samples 的 vroid/beta 目录](https://github.com/madjin/vrm-samples/tree/master/vroid/beta)，通过 jsDelivr 获取，文件名未改动。五份文件内的 VRM 元数据均标注 CC0。另见 [pixiv 样本说明](https://vroid.pixiv.help/hc/en-us/articles/4402614652569) 和 [Sendagaya Shino 说明](https://vroid.pixiv.help/hc/en-us/articles/360013482714-Sendagaya-Shino)。

## BOOTH 本地检查

两份原始 ZIP 保留在上一级 `assets/`。从包中提取的 FBX、预设和检查结果放在本机 `BOOTH/` 下，供研究使用。用 Unity 时请从原始 ZIP 导入完整的 unitypackage。单独提取的预设供查阅参数，未包含配套资源与 .meta 文件。

骨骼与形变对照图（本地 `BOOTH/FBX-check.png`） · 作者提供的 10 秒动态对比（本地 `BOOTH/kita/previews/Free3_Motion_Preview.mp4`） · Aurora 包内清单（本地 `BOOTH/Aurora/package-files.json`）

| FBX | 骨骼总数 | PhysBone 组件数 | 旋转一根发骨时发生位移的顶点 |
| --- | ---: | ---: | ---: |
| HD001 短发（本地 `BOOTH/kita/FBX/HD001_Hair_Rigged.fbx`） | 28 | 10 | 538 |
| HD023 波波头（本地 `BOOTH/kita/FBX/HD023_Hair_Rigged.fbx`） | 40 | 13 | 400 |
| HD078 侧马尾（本地 `BOOTH/kita/FBX/HD078_Hair_Rigged.fbx`） | 57 | 9 | 202 |
| Aurora 长卷双马尾（本地 `BOOTH/Aurora/fbx/Aurora Hair.fbx`） | 59 | 4 | 2,980 |

两份 ZIP 通过 CRC 检查。kita 包内清单的 31 项 SHA-256 均匹配，三份 FBX 与 Unity 包中的副本逐字节一致。四段 MP4 均通过完整解码检查。在本目录执行 `shasum -a 256 -c BOOTH/SHA256SUMS` 可复核本地文件。

在 Blender 5.3.1 中分别导入，未发现无骨骼权重的顶点。按局部 X 轴旋转 10°，统计相对静止姿势位移超过 0.01 毫米的顶点。kita 选择 `HairGen_c01_00`，Aurora 选择 `Left_Twintail.001`。骨骼数含根与末端，组件数来自预设。受影响的顶点数量反映所选骨骼的控制范围，不能据此比较动态质量。

- **HD078** 的 9 条链中有 5 条长链，每条有 8 或 9 根带权重的发骨。单独转动一条链只影响一小束头发，适合研究外层卷梢怎样独立活动。包内动态报告仅测试头部碰撞。
- **Aurora** 的左右马尾各有 13 根带权重的发骨。前发、发饰、左马尾和右马尾分开设置，18 份预设对应同一个 FBX。以 Kipfel 预设为例，两条马尾引用地面碰撞体，前发和发饰未列出专用碰撞体。FBX 单独导入时存在原作者的外部材质路径，图中统一使用检查材质。部分顶点权重之和偏离 1，临时归一化前后本次姿势的最大差异小于 0.001 毫米，原件未改动。

此次检查未在 Unity 中运行 PhysBone，也未将外部发型装到哈基米上。转头、走路、跳舞时与脸颊、肩背和手臂的碰撞仍需在角色上单独验证。

## BOOTH 来源

下载需要登录 BOOTH。下列链接对应商品页的 ¥0 选项。三款动态对比已随 ZIP 提供，100 款旋转展示为单独下载的可选视频，本地未收录。

| 作者与商品 | 原始文件 | 参考内容 |
| --- | --- | --- |
| [kita atelier](https://booth.pm/ja/items/9092204) | [Hairstyles100_Free3_Hair_Rigged_FBX_PC_v1.zip](https://booth.pm/downloadables/10103535?variation_id=15179586) | HD001 短发、HD023 波波头、HD078 侧马尾，含 FBX 与 Unity 预设 |
| kita atelier | [Free3_Motion_Preview.mp4](https://booth.pm/downloadables/10103529?variation_id=15179586) | 三款发型的摆动和停止回弹 |
| kita atelier | [Hairstyles100_360_preview.mp4](https://booth.pm/downloadables/10069266?variation_id=15179586) | 100 款发型的旋转展示 |
| [SweetCloud_3D](https://booth.pm/ja/items/6769565) | [Aurora_Hair_0.4c.zip](https://booth.pm/downloadables/9802856?variation_id=11387431) | 超长波浪双马尾 |

按作者说明，kita atelier 禁止把发型作为独立素材再分发。Aurora 免费版仅供非营利用途。使用前请查看各自商品页与包内条款。
