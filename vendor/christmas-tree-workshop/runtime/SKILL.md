---
name: christmas-tree-workshop
description: 为用户亲手制作一棵可离线打开的 3D 圣诞树礼物：回顾共同回忆，不仅能原创设计小型 3D 礼物模型，更能把圣诞树本体、树顶与底座全部原创建模（如显微镜下的发光硅藻树、书堆树、星象仪树等），装进礼盒挂上树梢并附上留言，支持 360° 赏玩与 GLB 导出。适用于制作个性化圣诞数字礼物，不用于通用电商或静态贺卡。
---

# Christmas Tree Workshop · 圣诞树工坊

这个冬天，把你们之间的共同回忆，亲手做成一棵独一无二的 3D 圣诞树。

**原创建模才是这个工坊的灵魂，内置预设与松树形态只是辅助工具。**  
你不仅可以在礼盒里原创雕塑真正的 3D 纪念小物，还可以**连圣诞树本体（`tree.body`）、树顶（`tree.topperModel`）和底座（`tree.plinthModel`）一起原创建模**——比如在显微镜载玻片上用发光硅藻壳摆成的暗场圣诞树、由漂浮书本螺旋搭成的书塔树、由黄铜星象环构成的宇宙树、或是用透明玻璃晶体拼成的冬日矿石树！当然，当经典的冬夜松树最贴合你们的回忆时，也可以直接使用内置的 4 种松树形态作为衬托。

每一只礼盒拆开后，都会浮现你亲手设计的**真正 3D 模型**——收礼人可以在浏览器里 360° 旋转、放大端详，甚至一键导出 `.glb` 文件留作纪念。最终产出的只是一个**无需网络、无需服务器的单文件 HTML**。

---

## 找到你的工坊工具

- **独立发行包（推荐，零依赖）**：解压 `christmas-tree-workshop-standalone.zip`，进入包含 `craft.cjs`、`craft.py` 与 `workshop/` 的目录。只要环境有 **Node.js 18+** 或 **Python 3.8+** 任一即可离线构建。
- **源码仓库**：在仓库根目录执行 `npm install` 后，使用 `npm run craft -- work/your-tree.json --preview-svg`。

只编写配方 JSON（以及可选的本地 `.glb` 模型），不要改动渲染引擎源码。私人配方请放在本地的 `work/` 目录，不要覆盖公开的 `examples/`。

---

## 创作六步法

### 第一步：回顾共同经历，寻找有温度的细节
在动笔写配方之前，先停下来回想你们的共同对话、协作或记忆记录：
- 对方的热爱、专业或灵魂气质是什么？（显微摄影、天文学、烘焙、音乐、植物学、建筑、电子游戏、深夜读书……）
- 你们一起聊过哪首歌、哪本书、哪场下雪或停电的夜晚？有没有只有你们懂的暗号、小动物或约定？
- 问自己两个问题：
  1. **「如果这棵圣诞树本身也是送给 TA 的一件雕塑，它应该由什么材质、什么意象长成一棵树？」**
  2. **「如果遮住标题和署名，对方会从哪一件 3D 礼物一眼认出这是送给 TA 的？」**

### 第二步：构思原创的「树本体」与「树上礼物」，跳出固定模板
不要把自己局限于“绿色松树 + 星星、铃铛、圣诞袜”的套路：
- **树本体也可以 100% 原创（推荐！）**：
  - 使用 `tree.body`、`tree.topperModel` 与 `tree.plinthModel`，你可以用 `spiralArray`（螺旋阵列）、`radialArray`（放射阵列）、`lathe`、`extrude`、`tube`、自定义顶点 `mesh` 或 `.glb` 模型，亲手雕出任意形态的圣诞树（参考 `examples/diatom-microscope-tree.json`，灵感致敬 [@tyo_micro 的硅藻圣诞树作品](https://x.com/tyo_micro/status/2135699880085721587)：玻璃载玻片底座 + 暗场发光硅藻壳螺旋树体 + 放射虫星辰树顶）。
  - 引擎会自动对你的自定义 3D 树体采样真实几何包络轮廓（`envelopeProfile`），让礼盒、彩灯与挂饰自然贴合在你的原创雕塑外沿，**绝不穿模或埋进树体**！
  - 搭配 `tree.giftMount` 选择最契合树体的礼盒陈列方式：`"hanging"`（垂挂树梢，适合松树或繁茂枝干）、`"orbiting"`（失重悬浮光环环绕，极适合硅藻树/星象树/水晶树）、`"base-ring"`（整齐环放于底座周围）。
- **当经典松树更适合你们的故事时**：把内置 `tree.morphology`（`classic` / `lush` / `slim` / `alpine`）与 `tree.topper`（`star` / `snowflake` / `crescent` / `crystal` / `bow`）当作顺手的辅助底稿，把更多创意倾注在礼盒里的 3D 纪念物上。
- **礼盒数量**：通常 **3–8 份礼物**（支持 1–16 份）最有呼吸感，每件礼物都应是一个有故事的**原创 3D 小物**。

### 第三步：设计统一视觉风格的场景、光影与包装
选择最衬托树体与礼物的 `scene` 氛围基底（可自由覆盖灯光、挂球、雪花和礼盒配色；若使用原创发光树体如硅藻树，可设 `decorations.ornamentCount: 0` 与 `lighting.garland: false` 让雕塑本体成为视觉焦点）：

| 场景 ID | 中文意境 | 默认氛围与配饰 |
| --- | --- | --- |
| `nordic-night` | 北欧冬夜 | 深青冬夜渐变、暖金彩灯、复古挂球、经典星星 |
| `fireside-cabin` | 壁炉木屋 | 暖红壁炉火光、胡桃木底座、格纹丝带、明亮暖灯 |
| `snowy-dawn` | 初雪晨光 | 清透冬晨蓝、厚雪覆枝、冰晶雪花树顶、磨砂挂球 |
| `starlight-observatory` | 星穹天文台 | 深靛暗场星夜（极适合发光/玻璃/微光原创树体）、黄铜新月、烫金礼盒 |
| `winter-garden` | 冬日温室 | 森林深绿、哑光果浆与苔藓配色、棱光水晶树顶 |
| `velvet-parlor` | 丝绒客厅 | 莓紫丝绒暖光、香槟金彩灯、丝绒蝴蝶结树顶 |

- **包装花纹 `pattern`**：`solid`（纯色）、`striped`（条纹）、`polka`（波点）、`plaid`（格纹）、`foil`（烫金）。

### 第四步：创建原创 3D 模型（树体 + 礼物）并撰写留言
详细建模语法、阵列雕塑、坐标系与 PBR 材质配方请查阅 [references/model-guide.md](references/model-guide.md) 与 [references/recipe-schema.json](references/recipe-schema.json)。核心要点：
- **16 种声明式 3D 节点**：基础体（`box`/`sphere`/`ellipsoid`/`cylinder`/`cone`/`capsule`/`torus`/`torusKnot`/`polyhedron`）、雕塑曲线（`lathe` 旋转体、`extrude` 带孔倒角挤出、`tube` 3D 曲线管）、自由顶点网格（`mesh`）、以及层次与阵列器（`group`、`radialArray` 放射环形阵列、`spiralArray` 圆锥螺旋阵列）。
- **用 `spiralArray` + `radialArray` 雕一棵独一无二的树**：只需几十行 JSON，就能把任意原创小元件（硅藻盘、折纸鹤、书本、玻璃棱柱、花瓣、齿轮、音符）按螺旋或环形排布成层叠饱满的圣诞树，树体最高支持 **120,000 三角面**（单件礼物支持 **32,000 三角面**）。
- **导入 GLB**：任何礼物、树本体（`tree.body`）、树顶（`tree.topperModel`）或底座（`tree.plinthModel`）都支持 `{"kind": "glb", "src": "assets/item.glb"}`，构建时自动校验并内嵌进单文件 HTML。
- **自动归一与自动排布**：无需手动换算缩放与礼盒坐标——树体自动按 `tree.height` 归一落地，每件礼物自动居中归一，礼盒沿黄金角螺旋自动避碰排布。
- **写下真诚留言**：每份礼物的 `note` 支持多段换行（`\n\n`），只写正文即可（署名为 `meta.sender`，界面自动排版在右下角）。避免客套模板，写下只有你们懂的瞬间。

### 第五步：编写配方、构建 HTML 并检查效果
将配方保存为 UTF-8 JSON 文件（例如 `work/winter-tree.json`），然后构建并输出布局预览图：

```bash
# 独立包（推荐，Node 18+，含完整 3D 几何预编译与真实轮廓包络采样）
node craft.cjs work/winter-tree.json --preview-svg

# 独立包（Python 3.8+，环境有 Node 时自动调用 craft.cjs）
python3 craft.py work/winter-tree.json --preview-svg

# 源码仓库模式
npm run craft -- work/winter-tree.json --preview-svg
```

**构建后务必检查以下几项**：
1. 命令无报错退出，检查终端输出的树体与各礼物三角面数、礼盒最小间距（`minPairClearance >= 0`）与树体间隙（`minBranchClearance > 0`）。
2. 打开生成的 `layout-preview.svg`（正视图 + 俯视图）确认原创树体轮廓完整、礼盒高低错落、环绕均匀。
3. 若环境支持浏览器，打开生成的单文件 HTML 实测旋转、缩放、点击拆盒、独立 3D 旋转与 `.glb` 导出；若某件模型比例失衡、悬空或光照太暗，调优配方重新构建直到满意。

### 第六步：交付最终礼物，守住惊喜不剧透
- **只把命令行最后一行输出的那个 `.html` 文件发给用户**（不要把配方 JSON、模型源码、预览图或工具包一并附带）。
- 交付文案保持克制和温柔：告诉对方怎么打开（例如「下载后用浏览器打开，拖动旋转圣诞树，点击礼盒拆开看看，还可以 360° 转动里面的 3D 小物或导出成 GLB」）。
- **严禁提前剧透**：不要在回复里列举树的具体彩蛋或每件礼物的内容，也不要提前复述留言，把拆开那一刻的惊喜完整留给收礼人。

---

## 最小可运行原创树配方速查

```json
{
  "schemaVersion": "1.0",
  "meta": {
    "title": "玻璃星尘小树",
    "subtitle": "原创雕塑树体与折纸小船",
    "recipient": "Lin",
    "sender": "Kai",
    "dateLabel": "DEC 2026",
    "locationLabel": "ATELIER",
    "language": "zh-Hans"
  },
  "scene": "starlight-observatory",
  "tree": {
    "height": 5.8,
    "giftMount": "orbiting",
    "body": {
      "kind": "procedural",
      "parts": [
        {
          "type": "cylinder",
          "radiusTop": 0.05,
          "radiusBottom": 0.22,
          "height": 4.8,
          "position": [0, 2.4, 0],
          "material": { "color": "#a5f3fc", "emissive": "#0284c7", "emissiveIntensity": 0.5, "opacity": 0.72, "clearcoat": 1.0 }
        },
        {
          "type": "spiralArray",
          "count": 20,
          "turns": 3.2,
          "radiusBottom": 1.55,
          "radiusTop": 0.16,
          "height": 4.6,
          "scaleStart": 1.0,
          "scaleEnd": 0.35,
          "children": [
            {
              "type": "torus",
              "radius": 0.24,
              "tube": 0.035,
              "material": { "color": "#5eead4", "emissive": "#0d9488", "emissiveIntensity": 0.65, "clearcoat": 1.0 }
            }
          ]
        }
      ]
    }
  },
  "lighting": { "garland": false },
  "decorations": { "ornamentCount": 0 },
  "gifts": [
    {
      "id": "paper-boat",
      "title": "折纸小船",
      "note": "愿明年所有的远行，都有顺风与灯火相伴。",
      "wrapping": { "boxColor": "#0f3d4c", "ribbonColor": "#e8c770", "pattern": "foil" },
      "model": {
        "kind": "procedural",
        "idleAnimation": "bob",
        "parts": [
          {
            "type": "mesh",
            "vertices": [
              -0.42, 0.14, 0.0,
               0.42, 0.14, 0.0,
               0.0, 0.0,  0.18,
               0.0, 0.0, -0.18,
               0.0, 0.34, 0.0
            ],
            "indices": [0, 2, 1, 1, 3, 0, 0, 4, 2, 2, 4, 1, 1, 4, 3, 3, 4, 0],
            "material": { "color": "#f6edd9", "roughness": 0.72, "flatShading": true, "doubleSided": true }
          }
        ]
      }
    }
  ]
}
```
