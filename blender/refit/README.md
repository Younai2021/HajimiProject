# 哈基米 PC 着装模型

网页与 Blender 着装副本共用一套转换后的数据。打开 Blender 着装副本后，选中“PC · 着装开关”，在自定义属性里切换衣装。未着装的完整素体仍有 16,704 个面。隐藏上衣会一起停用衣缘压肤和上衣遮挡。网页端的衣袖、鞋子、袜子保留独立开关。

## 日常构建

在仓库根目录运行以下命令即可使用已有的转换数据。Blender 的命令行路径可通过 `BLENDER_PATH` 指定。导出脚本从基础文件新建场景，会覆盖本地的着装副本，手工编辑过的副本应另存。

```sh
npm run outfit:blend
npm run build
```

## 从本地 FBX 重新提取

仅在重新制作衣片时需要此步骤。当前部件索引对应 `gemini-body` 的 68 个网格，头发和手部还依赖配套版本的 PC 顶点顺序。切换 FBX 或重新拓扑后应先核对索引、蒙皮和裁片边界。工作目录中的中间数据包含米制 Y 向上坐标、面、采样颜色和 UV。渲染端的 1 个 PC 单位等于 140 毫米。

```sh
BLENDER="/Applications/Blender.app/Contents/MacOS/Blender"
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/refit/reference.py
"$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/refit/refHair.py
python3 blender/refit/bodice.py
python3 blender/refit/skirt.py
python3 blender/refit/refTail.py
python3 scripts/refHands.py
python3 scripts/refShoes.py
```

Python 脚本需要 NumPy，抽取鞋袜和裙袖时还会使用本项目的 Node 依赖。生成数据位于 `src/generated`。重跑日常构建即可更新本地网页和 Blender 着装副本。

## 迁移范围

- 呆毛、双侧发团及胸前两束卷发沿用参考网格。保留原刘海、鬓发、猫耳与面部控制，胸发沿用头部和头发骨骼、俯仰及指星修正。
- 上衣原扫描与皮肤、发束及前腰带连在一起。沿参考网格 11、51 和 6 的横截面重新布置连续裁片，重建包边、衬面与肩带。保留正面的贴合曲线，背部按旧版的细肩带、交叉织带和后腰开口重新裁片，遮挡和衣缘压力只作用于覆盖区。星扣按 61 号网格的尺寸重建独立金框与彩色切面。上衣通过最近的六个躯干顶点跟随骨架和形态键。衣缘的压肤上限为 2.24 毫米。
- 袖子采用较完整的一侧镜像，避开另一侧粘连的侧裙。后袖星扣与翻边共用同一组变形坐标。袖口与鞋袜的窄包边用等值线切割网格，颜色分界处分离顶点。前裙片、白色裙褶、飘带和链饰按 FBX 部件标记分色，保留白褶，另外绑定 13 枚刚性星扣。尾根取自 6 号网格的表面轮廓，过渡到原有 64 点环和摆动链。
- 鞋底、鞋面与袜筒分别从左右参考件提取。鞋侧蝴蝶结随袜筒切换。穿鞋抬脚时的前掌支点在鞋底接触区前缘，距模型原点前方 137.94 毫米。
- 双手把参考表面映射到 PC 手部拓扑。校准掌形、指骨和权重后，手势切换仍保留手部修形。Blender 在原 99 个形态键外增加一个常驻手型键。网页端在手腕弯折时另做动态体积补偿。
- 颜色由分区顶点色、独立金属与宝石切面和实时材质共同构成。上衣保留拟合后的 UV，袖子、裙片与鞋袜使用静止态的环绕坐标，发束使用顺着发丝的绘制坐标。网页的漆皮高光和罗纹细节由着色器计算。Blender 副本保留骨架和切换驱动，实时衣料避让、发梢弹性和交互控制在网页中计算。

## 检查

```sh
node tests/check-pc-bodice.mjs
npm run outfit:check
node --test --test-concurrency=1 tests/siroino.test.mjs tests/forelock.test.mjs tests/refHair.test.mjs
```

第一条命令将运行时可见皮肤和上衣送入 Blender 的 BVH 进行三角面相交检查。覆盖默认站姿、两端呼吸和 11 个动作的定点采样。测试不涵盖任意实时追踪姿态、衣物自身相交或全部动作帧。
