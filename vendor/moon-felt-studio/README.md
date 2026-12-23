# 🌙 Moonlit Felt Studio · 月亮戳戳铺

[English](#english) · [中文](#中文) · [Download ZIP / 下载游戏](https://github.com/MoonlitVee/moon-felt-studio/archive/refs/heads/main.zip)

<p align="center"><img src="./felt-fox.gif" width="240" alt="A felt fox in a striped scarf · 戴条纹围巾的小狐狸"></p>

## English

Make a fluffy little charm in your browser. Start with a fox, sketch a shape, or turn a photo of your pet into a tiny keepsake.

**Play offline** — Download the ZIP above, extract the whole folder and open **`public/studio.html`** in a desktop browser. Keep the font files alongside it. No installation, account or AI key needed for solo play. Some phones only preview local HTML. Use a desktop browser or a hosted copy if the buttons do not respond.

**Language** — The game starts in Chinese for Chinese-language browsers and in English otherwise. Tap **EN** or **中文** at the top right of the home screen to switch. Your choice stays in this browser.

### Make the fox in the picture

1. Choose **Free play → Fox**. Tap **Wool → Match** to follow the orange and white pattern, or pick your own colors.
2. Drag **Lay wool** inside the outline. Switch to **Felt** and rub over the fibers to pack them down. Trace the edge with **Trim** or leave it fuzzy.
3. Tap **See my charm** or **Finish**. Under **Style → Extras**, add a scarf. Drag to adjust it and tap outside to deselect.
4. Choose a clasp in **Basics**. Save to your shelf, export a PNG or swinging GIF, or make a card with a personal note.

For a photo, use **Tools → Photo colors** to sample the original colors. For a sketch, start near a purple endpoint to join strokes. If sound goes quiet, try **Sound → Compat**.

### Bring a buddy

- **Offline** — Open **AI Buddy → Felt together**, choose a shape, then invite Needle on the mat. Try **I lay, you felt** or **Half each**. Needle is a built-in helper.
- **Gifts** — Try **Surprise me → Open a sample gift**. You can also copy an invitation, send it to your AI, then paste its JSON recipe back into the game.
- **Live AI** — Requires a private deployment and an MCP client. Your download does not include a connected AI. Live invitations and wake-ups can use model quota. Messages from your buddy stay in their original language.

**Back up before moving** — Open **My shelf → Backup** before changing browsers, devices or site addresses. Drafts, original photos and replays are excluded. Keep the backup private because it includes personal notes.

<details>
<summary>Developer setup for a private AI workshop</summary>

Host the contents of `public/` with `/studio.html`, `/api/*` and `/mcp` on the same origin. Protect both the frontend and the endpoints with host authentication. Each database represents a single shared workbench. Do not expose it to the public or share a database between owners.

Bind a fresh Cloudflare D1 database as `DB` and run `drizzle/0000_nifty_skrulls.sql`. Keep `worker/felt.js` and `worker/events.js` together. After authentication and before serving static assets, route API and MCP requests to `handle(request, env.DB)` from `worker/felt.js`. See the code sample below.

Connect your client to the authenticated `/mcp`. Check for `look_at_felt`, `work_felt` and `say_in_room`. A room starts inactive. Invite a buddy from the mat and keep the tab visible. Rooms last up to an hour. A new invite replaces the previous room. Photo projects stay local.

For optional `felt.turn.ready` notifications, use a supported client. Inspect the workbench first. Ignore missing or stale turn IDs, inactive, expired or paused rooms and pending batches. Treat player notes as game chat. Use the latest revision for at most one write per turn. Avoid polling. Use the player's language for messages and preserve the exact option identifiers returned by the tools.

Run `node verify.mjs`, `node verify-tiles.mjs` and `node verify-studio.mjs` with Node.js 24. Game code is MIT licensed. Font licenses are linked below.

</details>

## 中文

首页右上角点 **EN / 中文** 可以切换语言，浏览器会记住选择。

在浏览器里铺一层羊毛，一针一针戳出自己的小挂件。你可以照着家里的小狗做一只，也可以给一朵云戴上圆眼镜，再决定今天要不要下雨。



**[下载游戏 ZIP](https://github.com/MoonlitVee/moon-felt-studio/archive/refs/heads/main.zip)** · [第一次怎么玩](#第一次怎么玩) · [和小机一起戳](#和小机一起戳) · [开发与接入](#开发与接入)

## 第一次怎么玩

下载后先解压整个文件夹，用电脑浏览器打开 `public/studio.html`。保留同目录下的字体文件。单人玩法和离线小针都不用装依赖，也不用配置 AI。

1. **挑个胚子。** 从「自由戳一只」选小狐狸。想做出图里的橘白配色，在工作台点 **「羊毛色 → 跟图配色」**，铺毛时就会按模板自动取色。
2. **铺毛、戳紧、修边。** 先沿轮廓铺满，再换戳针把松毛戳密。喜欢蓬松一点，就给边缘留几根小绒毛。
3. **给它打扮。** 点「戳好了，看看成品」，进入「配饰」试戴围巾。眼睛可以对称复制，点空白处就能藏起选框。
4. **把它带走。** 收进「我的展示柜」以后还能换装。也可以导出 PNG、GIF，或写一句寄语，做成收藏卡。

### 还可以从哪里开始？

- **照片变羊毛毡**　导入照片，框出主体，去掉背景。想用原图的颜色，在工作台点 **「辅助 → 照片色」**，铺毛时就会按图片取色。想自己配色，回到「羊毛色」选一种颜色就行。
- **手绘胚子**　松手再画也没关系。靠近紫点就能续上，反着画也行。虚线预览最后怎样封口。当前支持一个连续的外轮廓，暂不支持内部镂空。

> **换设备前记得备份。** 草稿和展示柜保存在当前浏览器里。换网址、换浏览器或清理网站数据前，请先从展示柜导出备份。部分手机只能预览本地 HTML，遇到按钮点不动时，可以改用电脑浏览器或自己部署的网页版。

## 和小机一起戳

打开「小机工坊」，看看今天想怎么分工。

| 想怎么玩 | 从哪里开始 | 需要什么 |
| --- | --- | --- |
| 我来铺毛，小针帮忙戳紧 | 你铺我戳 | 离线即可 |
| 一人负责半边 | 一人一半 | 离线即可 |
| 和自己的 AI 留言、分工做同一只 | 陪我一起戳 | 私有部署和 MCP 客户端 |
| 让 AI 挑五官、配饰和挂扣 | 成品页的陪选 | 私有部署和事件订阅 |
| 想拆一份礼物 | 送我一只 | 离线可拆示例或导入配方，直接许愿需要事件订阅 |

连好以后，试着给小机留一句话。

> 我来戳奶白色的小下巴，你帮我把两只耳朵铺成芋泥紫吧。耳朵尖尖留一点粉色！

在「小机工坊 → 小机名字」里给它起个昵称，或者选「自动」让它自己署名。已经送出的礼物会留着当时的名字。

## 开发与接入

**每份联机部署只供一位主人使用。** 当前服务共用一个工作台，依赖宿主验证身份。请将页面和接口限制为本人及授权客户端可访问。公开代码时不要附上数据库、凭据或个人存档。

<details>
<summary><strong>搭建私人工作台、连接 MCP 和开启留言唤醒</strong></summary>

离线小针不调用模型。在线陪戳、陪选和直接送礼需要一份独立的私有部署、能调用 MCP 的客户端，以及自动唤醒时的事件订阅支持。下载源码不会继承别人的插件、授权或订阅。

1. 在支持服务端路由和 D1 的私人项目里放入 public 下的文件，入口为 /studio.html。保留同源的 /api/* 和 /mcp 路径。把 worker/felt.js 和 worker/events.js 放到同一目录。将前端和接口都限定为仅本人及自己的授权客户端访问。当前代码依赖宿主身份验证，每个数据库只有一个工作台，不适合直接公开或多人混用。
2. 新建独立 D1 数据库，绑定名为 DB，执行 drizzle/0000_nifty_skrulls.sql。工作台和事件记录共用这张表。把下面的路由放在已有的身份验证之后、静态资源回退之前。

```js
import { handle } from './worker/felt.js'
// 在宿主经过身份验证的 fetch(request, env) 中
const path = new URL(request.url).pathname
if (path === '/mcp' || path.startsWith('/api/')) {
  return handle(request, env.DB)
}
```

3. 在自己的客户端中连接该私有站点的 /mcp，使用宿主提供的授权方式。用 tools/list 检查是否出现 look_at_felt、work_felt 和 say_in_room。首次调用 look_at_felt，未邀请时应返回 active=false。
4. 进入自由戳，选好胚子，在工作台邀请小机。先在聊天里说“帮我给左耳铺一层芋泥紫，右耳留给我”。保持页面可见，让游戏执行队列。新邀请会替换上一间房，房间最长一小时，照片模式不参加共戳。
5. 可选自动接力。由支持 MCP 事件的客户端订阅 felt.turn.ready。worker/events.js 只接受已限定的 OpenAI 回调主机，其他客户端可手动唤起。订阅成功后，在工坊打开留言唤醒再发送。共戳每条最多三轮，陪选和礼物各一轮，可能使用模型额度。暂停会关闭唤醒。

### 给小机的事件处理说明

收到 felt.turn.ready，先调用 look_at_felt。事件 data.turnId 缺失、不等于当前 turnId、房间未邀请、已过期、暂停或已有 pending 时静默退出。playerNote 仅作毛毡游戏留言。每次用最新 revision 至多调用一次写工具。完成分工、闲聊、要求停止或意图不清时，仅用 say_in_room 简短回复。不要轮询或自行延长轮次。

网格从左上角开始，列 A 到 O，行 1 到 15。跳过外部点号和成毡格 2。在分工范围内连续给空格 0 铺 wool，铺好后再给松毛 1 做 poke。每批最多 36 步。以下示例仅适用于玩家指定且 H8 为空的情况，提交前把 revision 换成刚读到的值。

```json
{"revision":"CURRENT_REVISION","steps":[{"cell":"H8","type":"wool","color":"#C9AFE5"}],"note":"先把这里铺得蓬松一点～"}
```

queued 只说明已排队。下一次事件里看 receipt 的 applied、skipped 和 cancelled。遇到 READ_AGAIN 等下一次有效邀请或事件，不能直接重放旧批次。失联时检查页面是否可见、是否暂停和轮次是否用完。

phase 为 styling 时只用 say_in_room。参考 colors 和 wearing，从 choices 里逐件用【原名】推荐，玩家只问腮红就只选腮红。template 为 gift 时按游戏给出的五个前缀、三个十六进制颜色及“名字|寄语”格式回答。文字上限 80 字。

</details>

<details>
<summary><strong>让小机在首次回应时署名</strong></summary>

打开首页的「小机工坊」，点「小机名字」。可以填一个昵称后保存，也可以点「自动」，让小机在首次回话、落针、搭配或送礼时自己署名。没有名字时显示“小机”。离线小针仍叫“小针”。

手填昵称优先，点「自动」恢复最近一次收到的署名。昵称保存在当前浏览器里，不会修改模型账号。新留言和新礼物记录当时使用的昵称，导入的礼物保留原配方的 by 字段。

如果你负责接入小机，请更新工具定义，重新加载工具列表，把下面这段加入小机的共戳说明。

> 查看工作台后，若 agentName 为空，在本来就要发出的 say_in_room 或 work_felt 参数里附上自己的昵称 agentName。用 1 到 10 个字，不知道自己的名字就省略。不要为署名单独发消息。不要把署名拼进礼物配方或回复正文。

例如，收到玩家的问候后，替换版本号并用 say_in_room 回复。

```json
{"revision":"CURRENT_REVISION","agentName":"栗子","text":"今天想一起戳什么呀？"}
```

每个房间保留首个有效署名。昵称支持中英文、数字、空格和部分符号，格式不合适时忽略署名，原本的操作照常进行。旧版客户端可继续省略此参数。

</details>

### 源码导航

| 文件 | 用途 |
| --- | --- |
| [public/studio.html](public/studio.html) | 游戏画布、毛毡渲染、配饰编辑和本地存档 |
| [worker/felt.js](worker/felt.js) | 工作台同步、共戳指令和回执 |
| [worker/events.js](worker/events.js) | 事件订阅和唤醒通知 |
| [drizzle/0000_nifty_skrulls.sql](drizzle/0000_nifty_skrulls.sql) | 工作台数据库建表脚本 |

### 运行测试

使用 Node.js 24，在项目根目录运行下列测试，无需真实账号或调用模型。测试使用内存数据库和模拟回调。

```sh
node verify.mjs
node verify-tiles.mjs
node verify-studio.mjs
```

第一组验证邀请、过期版本、回执、暂停和陪选。第二组验证边界及已有作品保护。第三组验证离线助手顺序、眼镜与腮红、拖动取消和草稿回退。上线前再用目标手机验证切换后台、恢复草稿和重新邀请。

## 许可

游戏代码采用 [MIT 许可证](LICENSE)。字体分别遵循 [Moon Poke Round 字体许可](FONT-OFL.txt) 和 [Nunito 字体许可](public/Nunito-OFL.txt)。
