# 人体动作工作室 · Human Motion Studio

**[在线体验人体动作工作室 →](https://ghsaimo.github.io/human-motion-studio/)**　支持电脑和手机，无需安装。

在浏览器中预览 3D 人物动作、切换服装、调整镜头和观察布料运动。项目内置 **20 个动作、17 套服装**，默认角色穿雾紫色瑜伽服，扎高马尾，戴白色口罩，赤足行走。

## 健身动作

![工作室实机画面。上排为开合跳、高抬腿、后踢腿、交替直拳，下排为深蹲、后撤弓步、侧弓步和站姿侧屈。角色穿瑜伽服，戴白色口罩。](./docs/fitness.webp)

以上画面由本仓库的模型、动作和渲染器生成。[查看原图](./docs/fitness.webp)

## 快速开始

使用 Node.js 22 和支持 WebGL 2 的浏览器。仓库包含可编辑的 GLB 人物、动作源码、仿真参数和编译好的 WebAssembly 文件。安装依赖后可在本机运行，无需模型下载服务、云端 GPU 或 API 密钥。

```bash
git clone https://github.com/GHSaiMo/human-motion-studio.git
cd human-motion-studio
npm ci
npm run dev
```

打开终端显示的本地地址，默认是 [http://127.0.0.1:5173](http://127.0.0.1:5173)。拖动舞台旋转镜头，滚动或双指缩放。桌面端使用右侧面板，手机端使用底部标签。

- **动作**可切换预设、暂停、重新播放或调节速度。面板的 1.00× 对应每秒播放 0.75 秒动作时间。
- **人物**可摘戴白色口罩、设置胸部动态模拟。换装时保留口罩设置。
- **服装**可切换服装、鞋袜。选用带动态裙摆的服装时会显示布料硬挺度、阻尼和风力。
- **镜头**提供正面、斜侧、侧面和背面视角，可切换全身、上半身、面部等取景范围。

查看脸部细节时，先在「人物」中选择「不戴口罩」，再在「镜头」中选择「面部特写」。拖动舞台即可从不同角度查看脸型和眨眼效果。

## 动作库

| 分组 | 动作 | 实现 |
| --- | --- | --- |
| 基础 | 台步、跑步、站立、舞蹈 | [台步](./src/engine/runwayWalk.ts)、[步态与八拍舞步](./src/engine/basicMotion.ts) |
| 健身 | 开合跳、高抬腿、后踢腿、交替直拳、深蹲、后撤弓步、侧弓步、站姿侧屈 | [动作周期](./src/engine/fitness.ts)、[深蹲](./src/engine/proceduralMotion.ts) |
| 瑜伽 | 树式、幻椅式、战士二式、三角式 | [平衡](./src/engine/yogaBalance.ts)、[伸展](./src/engine/yogaFlow.ts) |
| 钢管舞 | 绕杆步、扶杆侧展、椅式旋转、飞燕旋转 | [动作轨迹](./src/engine/poleDance.ts)、[手部握点](./src/engine/poleGrip.ts) |

切换瑜伽或钢管舞动作时，工作室会放置对应的瑜伽垫或钢管。所有内置动作均由代码生成。可以在同一动作下切换服装、对照不同的裙摆和鞋底支撑效果。

## 修改项目

| 目标 | 从哪里开始 |
| --- | --- |
| 修改预设名称、顺序、配色和默认搭配 | [presets.ts](./src/config/presets.ts) 中的服装与动作列表，首项为默认值 |
| 编辑身体与骨骼 | 用 Blender 导入 [studio-muse.glb](./public/assets/characters/studio-muse.glb)，保留蒙皮、骨骼名称、网格槽位和顶点顺序 |
| 调整五官、眼神、眨眼与口罩 | [头部与身体模型](./public/assets/characters/studio-muse.glb)、[面部贴图](./src/assets/muse-face.jpg)、[面部着色与眨眼](./src/engine/portrait.ts)、[口罩网格](./src/engine/museMask.ts) |
| 修改运动和落脚位置 | [姿势控制](./src/engine/exercisePose.ts)、[骨骼播放与过渡](./src/engine/posePlayer.ts)、[贴地与碰撞](./src/engine/bodySurface.ts) |
| 改服饰和配件 | [贴身衣物](./src/engine/runwayOutfit.ts)、[制服上衣](./src/engine/wardrobeBlouses.ts)、[裙装](./src/engine/dressSkirts.ts)、[配饰](./src/engine/wardrobeTrims.ts) |
| 修改中文界面或渲染逻辑 | [页面](./index.html)、[交互](./src/main.ts)、[样式](./src/styles.css)、[Three.js 场景](./src/engine/studioEngine.ts) |

脸型和眼睑动画数据保存在 GLB 中。编辑模型时，请保留 `StudioFemaleBodyMesh` 与 `StudioFemale_Brows` 上的 `eyeBlink` 和 `lidArc` 形态键，让眼睑与睫毛同步运动。保留 `StudioFemale_Eyes` 和 `StudioFemale_Hair` 的名称。更换贴图时，需在 `portrait.ts` 中对齐眉眼、鼻尖和唇线的投影坐标。

自定义骨骼动画可在 `MOTION_PRESETS` 中新增 `kind: 'clip'` 的预设，设置 `sourceUrl` 和 `clipName`，由[重定向模块](./src/engine/retarget.ts)匹配骨骼。

### 物理仿真

- **裙摆**使用 [Rust XPBD 求解器](./wasm-physics/src/lib.rs)，根据浏览器支持选择 SIMD、标量 WebAssembly 或 [TypeScript 回退](./src/engine/wasmCloth.ts)。身体、手臂和腿部为布料提供碰撞约束。
- **胸部动态**使用 [NatuPy 的 TypeScript 移植](./src/engine/natupy/model.ts)。[实时驱动](./src/engine/natupy/drive.ts)采样胸椎和上臂，[表面映射](./src/engine/natupy/surface.ts)将左右各 19 个点的位移同步应用到身体、上衣、贴身配饰与阴影。可跟随服装、手动指定四种支撑方式或关闭。柔软度范围为 1.00× 至 2.00×，回弹阻尼范围为 25% 至 100%。
- 仅为成年角色缪斯启用 NatuPy，400 mL 系数是动画参数。抬臂过头、快速旋转等动作的仿真为近似结果，不用于评估实际服装性能。

## 测试与构建

```bash
npm test              # 面部模型与贴图、骨骼输入、表面映射、Python 参考数据对照
npm run typecheck     # TypeScript 类型检查
npm run build         # 生成 dist/
npm run preview       # 本地预览生产构建
```

合并到 `main` 后，[GitHub Actions](./.github/workflows/pages.yml) 会自动运行测试和生产构建，成功后将 `dist/` 发布到 GitHub Pages。

仅在修改 Rust 求解器后需要安装 Rust 工具链和 Bash，并重新编译两份 WASM。

```bash
rustup target add wasm32-unknown-unknown
npm run build:wasm
```

个人参考资料和未授权导入素材请放在已忽略的 `private/` 或 `local-assets/`，并在分享前检查 Git 暂存区。Vite 会把 `public/` 中的文件复制到 `dist/`，即使 Git 已忽略这些文件。

## 许可与来源

- 本项目的原创代码采用 [MIT 许可](./LICENSE)，欢迎 Fork、修改和提交 Pull Request。发布修改版时请保留相关版权和许可声明。
- 身体使用 [MakeHuman / MPFB 的 CC0 核心资产](https://static.makehumancommunity.org/about/license.html)。头部通过 [Photohuman](https://github.com/super3/photohuman) 拟合，基于 [Google GNM](https://github.com/google/GNM) v4（Apache-2.0），经重新塑形、蒙皮后与身体连接。模型内的 `asset.extras.licences` 和 `asset.extras.modifications` 保留了第三方许可与修改说明。
- 脸部模型和配套贴图由照片拟合生成。代码的 MIT 许可不包含肖像授权。展示或转发人物模型时，请遵守模型内的 `asset.extras.consent` 说明，取得照片中本人的同意。
- [NatuPy](https://github.com/mino-minomushi/NatuPy/tree/00693ac8ff7d0aabfc1df9e6b101fb065cb20e20) © 2026 るー。项目保留[上游 MIT 许可](./public/assets/natupy/LICENSE.txt)、[四组系数](./public/assets/natupy/)和[参考数据的生成方法](./tests/natupy.mjs)。
- 渲染使用 [Three.js](https://github.com/mrdoob/three.js/blob/r174/LICENSE)，开发和打包使用 [Vite](https://github.com/vitejs/vite)。第三方依赖依各自的许可分发。
