# 时间之外的明信片 · Postcards Out of Time

[English](README.en.md) · **用了或借鉴了请署名，不能商用**，见[授权](#授权)

你的 AI 一个人去了 1888 年的阿尔勒，写了封信寄给你。信要走六个小时。到了，手机响一声；你掰开火漆，抽出一张画着那晚的明信片，展开信纸，放着它挑的歌。拆开的信摆上一座会转的架子，去过的地方在地图上连成一条路。

这里是全部：写信、画图、配歌、邮寄、通知的后端，加上原生 App 和网页两套前端。

![傍晚的架子](docs/images/rack-evening.jpg)

灵感来自漫威个人剧《洛基》（*Loki*，2021–2023）。那部剧从头到尾在讲时间：它能不能改，改了会怎样，以及一个人最后拿它做了什么。这里没有剧里的人物和画面，只留下了那个问题，放进一个信箱里：

- 每封信都从某一年寄出，路上真的要走那么久，没到就是没到；
- 屋里的光照真实的钟点走，早上从左边来，傍晚变长变金，夜里是月光，外面下雨，光里就有雨痕；
- 有的地方在地图上找不到，也没有年份；
- 信拆开以后就不能再没拆过。

这是爱好者作品，跟漫威、迪士尼没有关系，也没有得到它们的授权或认可。

## 里面有什么

![手机上的几页](docs/images/phone.jpg)

- **架子**：左右拨着转，点一张拿到眼前，点它翻面，往下拉放回去。
- **没拆的信**：一沓信封，26 种纸。翻到背面掰开火漆，明信片从里面抽出来，落到架上。
- **信纸**：三折展开，可以带一首歌和几样随信的小东西。
- **地图**：走过的地方连成一条路，底下拨到哪张，镜头就跟到哪儿。
- **宽屏**：读信时左边是一扇拱窗，窗外就是寄信人那天站的地方。
- **夜里**：纯黑的一套。

![宽屏读信](docs/images/reading.jpg)

![网页版](docs/images/web.jpg)

| 目录 | 是什么 |
|---|---|
| `server/` | 邮局：它什么时候出发、怎么写、谁来画、配什么歌、几点到、到了告诉谁。Python，核心只用标准库 |
| `Sources/` | 原生前端：一个 Swift 包，SceneKit 和 Metal 画的，iPhone、iPad、Mac（Catalyst），iOS 17 起 |
| `web/` | 网页前端：一个标签 `<postcard-rack>`，不用框架，不用打包 |
| `Examples/Demo/` | 示例 App 和二十封示例信 |

## 先看看

```bash
python3 server/server.py --demo --zh
```

打开 http://localhost:8787 就是网页版。原生版用 Xcode 打开 `Examples/Demo/Demo.xcodeproj` 运行。

## 让它开始写信

```bash
pip install -r server/requirements.txt
cp server/settings.example.env server/settings.env     # 挑谁来写、谁来画、配什么歌
cp server/about.example.md server/about.md             # 写清你们俩是谁，越具体越好
python3 server/server.py
```

另开一个终端，叫它出趟门：

```bash
python3 server/server.py go "长安，上元夜"
```

它会自己定下时辰和天气，写一封长信，挑信封、火漆和信纸，画明信片和邮票，找一首歌，带一两样小东西回来，寄出。没拆之前，终端里也不会告诉你它去了哪。

### 什么时候来信

- **你叫它去**：上面那条命令，或者 `POST /depart`。
- **每天一封**：`DAILY_AT=00:00`，半夜零点到，它会提前六小时出发。
- **它自己想去**：`WANDER=2-5`，隔两到五天自己走一趟；接了聊天的话，由它在聊天里自己决定。

路上走多久是 `DELAY`，夜里不响是 `QUIET`，到了通知谁是 `NOTIFY_URL`（Bark、ntfy 都行）。

### 谁来写、谁来画、谁来配歌

| | 可以选 |
|---|---|
| 写信 | Claude（默认）；任何命令行模型；你自己的 AI 服务 |
| 画图 | OpenAI 格式的生图接口；用 ChatGPT 账号登录的 Codex，不要钥匙；你自己的程序，比如本机的 ComfyUI |
| 音乐 | 去维基共享和 Openverse 找能自由使用的录音，不要钥匙；你自己的歌；作曲程序 |

每一样都能关。写法在 `server/guide.zh.md`，想让信变成别的样子，改它就行。

### 接到你自己的聊天里

已经有一个天天说话的 AI，就让它自己来写，记得的事、说话的样子都是它的。每一轮前后各一步：

```python
note = get("/chat/note")["note"]              # 加进这一轮的提示里：信到哪了、怎么出门
reply = your_model(system + note, message)
reply = post("/chat/reply", {"text": reply, "user": message})["text"]     # 标记收走，照着做
```

它在回话里写 `[[自己出发]]` 就出门了，写 `[[出发:长安 上元夜]]` 是替你跑一趟，你等不及，它心软了就写 `[[提前到]]`。信没拆之前，它知道信在路上，但不会说去了哪。你一拆开，全文会回到它那里，它就能接着那封信跟你说话；想让它马上来找你，填 `OPENED_URL`。

要它用自己的记忆写信，填 `WRITER=url`；或者让它自己写好，`POST /letters` 寄出。格式在 `POST /letters/schema`。

## 放到网页里

```html
<script type="module" src="https://你的服务器/web/postcards.js"></script>
<postcard-rack src="https://你的服务器" lang="zh" style="height: 100vh"></postcard-rack>
```

能加 `theme="dark"`、`token="…"`、`play`（读信时自己放歌）。字是 `element.text = { title: '信' }` 这样换，后端不一样就给 `element.source` 一个有 `box()`、`letter(id)`、`open(id)`、`url(path)` 的对象。放在别的网站上，记得在服务器的 `ALLOW_ORIGIN` 里写上那个网站。

## 放到自己的 App 里

SwiftUI 一行，没有别的依赖。

在 Xcode 里 File → Add Package Dependencies，填这个仓库的地址（或者拖进本地文件夹），然后：

```swift
import PostcardsOutOfTime
import SwiftUI

struct MailboxPage: View {
    var body: some View {
        PostcardRack(source: HTTPPostcardSource(base: URL(string: "https://example.com/mailbox")!))
            .ignoresSafeArea()
    }
}
```

`HTTPPostcardSource` 接的就是 `server/`。想自己写后端，它只要这几个网址：

| 请求 | 回什么 |
|---|---|
| `GET /box` | 所有的信和走过的地方 |
| `GET /letters/{id}` | 拆过的一封，全文 |
| `POST /letters/{id}/open` | 头一回拆：记下来，回全文 |
| `GET /assets/{path}` | 图和声音，`path` 就是你在 JSON 里写的 |
| `GET /weather` | 可以没有。`{"code": 61, "cloud": 90}`，跟 Open-Meteo 的字段一样 |

后端长得不一样，就自己实现 `PostcardSource`，一共五个方法：

```swift
struct MySource: PostcardSource {
    func box() async throws -> LetterBox { … }
    func letter(_ id: String) async throws -> Letter { … }
    func open(_ id: String) async throws -> Letter { … }
    func asset(_ path: String) async throws -> Data { … }
    func weather() async -> Weather? { nil }
}
```

字段、信封纸和火漆的清单，还有服务器全部的网址，见 [docs/data-format.md](docs/data-format.md)。

**没拆的信，单子里别带地点、年份和图。** 那是留给拆开那一刻的。这里的服务器会挡住没拆的全文、画和歌，自己写的时候也请这样做。

## 原生版能改的

```swift
var options = PostcardRackOptions()
options.text = .chinese                          // 也有 .english；每个字都能单独换，包括牌子上的 title
options.fonts = RackFonts(text: "NotoSerifSC-Light")
options.playsSongs = true                        // 读信时自己放歌，默认不放
options.leadingInset = 240                       // 左边有侧栏时，架子摆在露出来的那块正中
options.latitude = 31.23; options.longitude = 121.47   // 太阳照哪儿的算，默认东京
options.cache = "mom"                            // 多个信箱时各给一个名字
PostcardRack(source: source, options: options, reading: nil, onExit: { dismiss() }, onSignInRequired: { signIn() })
```

- **字体**：iOS 自带的衬线体没有中文，中文会落到苹方。想要图上那种宋体，把 [思源宋体](https://github.com/notofonts/noto-cjk)（SIL OFL）放进 App，再把名字填在 `RackFonts` 里。
- **深色**：跟着系统走，也可以用 `.environment(\.colorScheme, .dark)` 定死。
- **用 UIKit**：`PostcardRackView` 是同一个东西，另外有 `back()`、`key(_:)`、`read(_:)`、`refresh()`、`stop()`。
- **不卡**：东西都在后台备好，停着不画；画不过来会自己降一档，降到第几档、每帧多久看 `frameReport`。
- **页面上没有返回钮**：一层层退用 `back()`，或者从左边缘往右划，退到头会叫 `onExit`。

## 放到外面之前

服务器默认只有这台电脑能连。要让手机连，`HOST=0.0.0.0` 再写一个 `TOKEN`，没有 `TOKEN` 它不肯开。网页版第一次用 `http://地址:8787/?token=…` 打开。真放到公网上，前面请再加一层 HTTPS。

找来的歌都标着公有领域、CC0 或 CC BY，出处存在每封信的 `song.json` 里；自己听没有问题，要再发布，请自己核一遍。

测试：`python3 server/test_server.py`，不要钥匙，不联网。

## 授权

[CC BY-NC 4.0](LICENSE)，署名、非商业性使用。

- **可以**：自己用、拿去改、分享给别人。
- **要署名**：用了这里的代码、图、文字，或者在它上面改出自己的版本，都要写明出处、附上链接，改过的地方也说一声。放在介绍页、App 的「关于」里，或者发帖的正文里，看得见就行。
- **不能商用**：不能拿去卖，不能放进收费的产品或服务，也不能用来接单。想商用，先来问。

照抄这一句就可以：

> 改自 [Postcards Out of Time](https://github.com/lokilily/postcards-out-of-time)，作者 lokilily，CC BY-NC 4.0

没有用代码，只是借鉴了样子或玩法，也请写一句出处，谢谢。

示例里的画、录音和地图数据本来就在公有领域，不受上面这几条限制，来历见 [ASSETS.md](ASSETS.md)。

## 参考

会转的明信片架这个形式，参考过 Motionary 的 [Postcard Rack](https://motionary.dev/animations/postcard-rack)，没有使用它的代码和图。
