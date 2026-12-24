# Christmas Tree Workshop 🎄✨

> 把你们的共同回忆，亲手做成一棵独一无二的 3D 圣诞树。  
> **原创建模才是灵魂，内置预设只是辅助工具**：不仅礼盒里的每件礼物都是 AI 原创的真实 3D 模型，连**圣诞树本体、树顶与底座**都可以 100% 原创雕塑（例如显微镜载玻片上的暗场发光硅藻树）——最终输出**单个可离线打开的 HTML 文件**，无需服务器或外部 CDN。

Christmas Tree Workshop 是一个开源 **Agent Skill** 与 3D 互动圣诞树创作工具包，创作理念致敬 [Cookie Tin](https://github.com/3lmglow/cookie-tin)。

---

## 核心特色

- **整棵树皆可 100% 原创建模（树体 + 树顶 + 底座 + 礼物）**：
  - 支持用 `tree.body`、`tree.topperModel`、`tree.plinthModel` 原创雕塑任意意象的圣诞树（如显微镜下的发光硅藻树、浮空书塔树、星象仪树、矿石水晶树等），或直接导入自定义 `.glb` 树体；内置 4 种松树形态与 5 种树顶仅作为可选辅助工具。
  - 提供 **16 种声明式 3D 节点**：基础几何体、`lathe` 旋转体、带孔倒角 `extrude`、`tube` 3D 曲线管、自由顶点网格 `mesh`，以及专为复杂雕塑设计的 **`radialArray`（放射阵列）**与 **`spiralArray`（圆锥螺旋阵列）**。
- **真实 3D 轮廓自动包络 + 3 种礼盒挂载方式**：
  - 构建器会对原创 `tree.body` 的真实 3D 顶点切片采样径向包络（`envelopeProfile`），配合面积加权黄金角螺旋与 3D 碰撞松弛求解器，确保 1–16 份礼盒自然环绕于任意异形树体外沿、绝不穿模或严重重叠。
  - 支持 `tree.giftMount` 三种陈列方式：`hanging`（垂挂树梢）、`orbiting`（黄铜光环失重环绕）、`base-ring`（底座环列）；`--preview-svg` 输出真实轮廓正视+俯视布局图。
- **真正的 3D 礼物，支持独立 360° 赏玩与离线 GLB 导出**：点击任意礼盒播放掀盖、星芒与模型浮现动画，随后在独立 **3D 礼物赏玩台** 中自由旋转、双指/滚轮缩放，并一键离线导出 `.glb` 文件。
- **100% 离线单文件交付 & 零依赖独立包**：内置 Three.js、`GLTFLoader`、`GLTFExporter` 与离线 `RoomEnvironment` 环境光，双击 `.html` 即可离线运行。独立发行包 `christmas-tree-workshop-standalone.zip` 仅需 **Node 18+** 或 **Python 3.8+** 标准库即可离线制作，无需 `npm install`。

---

## 如何使用

### 方式一：给 AI 安装 Skill / 使用独立发行包（推荐）

1. **安装 Skill**：将仓库中的 `skills/christmas-tree-workshop/` 复制到你的 Agent Skills 目录（如 Antigravity / Claude Code / Codex 的 skills 目录），或直接将 `dist/christmas-tree-workshop-standalone.zip` 解压后交给 AI 阅读其中的 `SKILL.md`。
2. 对 AI 说：
   > 请阅读 `SKILL.md`，根据我们的共同回忆，用 Christmas Tree Workshop 为我亲手原创建模一棵 3D 圣诞树，把成品单文件 HTML 发给我（先不要剧透里面的礼物）。
3. 在独立包目录中，AI 或你可以直接运行：
   ```bash
   # Node 18+（完整 3D 几何预编译验证 + 真实轮廓采样 + 布局预览）
   node craft.cjs work/my-tree.json --preview-svg

   # Python 3.8+（仅需标准库；若检测到 Node 18+ 会自动调用 craft.cjs）
   python3 craft.py work/my-tree.json --preview-svg
   ```
4. 交付时**只发送命令行最后一行打印的单个 `.html` 文件**。

### 方式二：从源码开发

需要 **Node.js 18+**（推荐 Node 22+）和 `npm`：

```bash
npm install
npm run example                     # 构建示例：星光工坊的圣诞树（含 layout-preview.svg）
npm run craft -- examples/diatom-microscope-tree.json --preview-svg   # 构建旗舰原创树：暗场硅藻圣诞树
npm run dev                         # 本地开发服务器实时预览
```

使用自己的配方（建议放在已 gitignore 的 `work/` 目录）：

```bash
npm run craft -- work/my-tree.json --preview-svg
npm run craft -- examples/fireside-cottage.json --scene nordic-night --out work/custom.html
```

---

## 场景预设与公开示例

内置 6 套精选场景（可在配方中指定 `scene`，或用命令行 `--scene <id>` 临时覆盖）：

| 场景 ID | 中文氛围 | 特点 |
| --- | --- | --- |
| `nordic-night` | 北欧冬夜 | 深青冬夜渐变、经典暖金彩灯、复古挂球 |
| `fireside-cabin` | 壁炉木屋 | 暖琥珀火光、胡桃木底座、格纹红金包装 |
| `snowy-dawn` | 初雪晨光 | 清冽晨蓝、厚雪覆枝、冰晶雪花树顶 |
| `starlight-observatory` | 星穹天文台 | 深靛暗场星夜（极适合原创发光雕塑树）、黄铜新月、烫金礼盒 |
| `winter-garden` | 冬日温室 | 森林深绿、哑光苔藓挂球、棱光水晶树顶 |
| `velvet-parlor` | 丝绒客厅 | 莓紫丝绒、香槟彩灯、立体丝绒蝴蝶结树顶 |

公开虚构示例位于 `examples/`（不含任何真实私人聊天或个人隐私）：

- [examples/diatom-microscope-tree.json](examples/diatom-microscope-tree.json)：**旗舰原创树体示例**——暗场显微镜下的硅藻圣诞树（灵感致敬显微摄影师 [@tyo_micro（このすこーぷ）的硅藻圣诞树作品](https://x.com/tyo_micro/status/2135699880085721587)）！包含玻璃载玻片+黄铜压片夹底座、三层螺旋发光硅藻壳树体（*Arachnoidiscus* 轮盘、*Triceratium* 三角棱镜、*Navicula* 硅质针）、立体放射虫星辰树顶、光环环绕礼盒（`giftMount: "orbiting"`）以及 4 件原创显微世界 3D 礼物。
- [examples/starlight-atelier.json](examples/starlight-atelier.json)：星穹天文台场景，包含顶点网格千纸鹤、黄铜望远镜、翻开的故事书、玻璃罩冬日微景、黑胶唱机。
- [examples/fireside-cottage.json](examples/fireside-cottage.json)：壁炉木屋英文示例，包含旋转体瓷茶壶、黄铜风暴灯、木质小火车、星光指南针。
- [examples/glb-showcase.json](examples/glb-showcase.json)：初雪晨光场景，演示本地 `.glb`（`examples/assets/crystal-prism.glb`）与程序化模型混排。

---

## 模块化项目架构

```text
christmas-tree-workshop/
├── schema/recipe.schema.json         # JSON Schema (Draft 2020-12) 配方规范
├── src/
│   ├── recipe/                       # 类型定义、6 套场景预设、严格白名单与安全校验
│   ├── layout/                       # 真实 3D 几何轮廓采样、树冠包络与自动防撞排布求解器
│   ├── models/                       # PBR 材质、16 种程序化/阵列/顶点网格编译器、离线 GLB 加载与导出
│   └── engine/                       # Three.js 渲染引擎、触控轨道控制器、树体/自定义雕塑、礼盒、3D 赏玩台
├── tools/
│   ├── craft.mjs                     # 核心构建 CLI（校验、GLB 内嵌、几何预编译、真实轮廓 SVG 预览）
│   ├── build-recipe.mjs              # 源码模式 Vite 单文件构建入口
│   ├── audit-licenses.mjs            # 第三方依赖许可证自动审计
│   └── standalone/                   # 独立发行包构建脚本（craft.cjs + 纯 Python craft.py + ZIP）
├── skills/christmas-tree-workshop/   # 标准 Agent Skill（SKILL.md + references）
├── docs/MODEL_GUIDE.md               # 3D 原创建模（树体 + 礼物）与材质创作指南
├── examples/                         # 公开虚构配方与示例 GLB
└── tests/                            # Schema、布局防撞、3D 模型与阵列编译、单文件安全与独立包测试
```

---

## 测试、打包与许可证审计

```bash
npm run typecheck          # TypeScript 严格类型检查
npm test                   # 单元测试（Schema、防重叠排布、程序化/阵列/顶点/GLB、离线单文件安全与隐私）
npm run standalone         # 生成 dist/christmas-tree-workshop-standalone.zip
npm run test:standalone    # 解压独立 ZIP，分别实测 Node 路径与纯 Python 标准库路径
npm run audit:licenses     # 审计全部第三方依赖许可证及 NOTICE 完整性
```

---

## 许可与致谢

本项目代码、文档、Skill 指南与示例配方采用 [MIT License](LICENSE)。  
生成的每一份离线 HTML 文件均自动在 `<template id="workshop-license">` 与 `<template id="third-party-notices">` 中内嵌项目许可与第三方依赖的完整许可全文，详见 [NOTICE](NOTICE)。

- **运行时依赖**：[Three.js](https://github.com/mrdoob/three.js)（MIT License），含 `GLTFLoader`、`GLTFExporter` 与 `RoomEnvironment`。
- **开发与打包依赖**：`vite`、`vite-plugin-singlefile`、`esbuild`、`ajv`、`ajv-formats`、`fflate`（MIT）；`typescript`（Apache-2.0）。
- **灵感致谢**：
  - 致敬 [Cookie Tin](https://github.com/3lmglow/cookie-tin)（MIT License）的开源礼物工坊理念与离线独立发行包工程实践。
  - 致敬显微摄影师 [@tyo_micro（このすこーぷ）的硅藻圣诞树作品](https://x.com/tyo_micro/status/2135699880085721587)，为本项目「树本体完全原创建模」的设计方向与 `examples/diatom-microscope-tree.json` 旗舰示例提供了核心灵感。
