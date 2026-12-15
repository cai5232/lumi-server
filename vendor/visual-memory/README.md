# Visual Memory · 聊天里的照片记忆

Visual Memory 是一个可以接到现有聊天应用里的 Python 插件。换了聊天窗口，AI 也能找回你发过的照片、当时说的话，以及后来做的选择。

> **[User name]**　（发来两张照片，一只红杯子，一只蓝杯子）这两个我都喜欢。  
> **[User name]**　最后选第二张。
>
> 几天后，换了个窗口。
>
> **[User name]**　还记得我上次选的杯子是什么颜色吗？  
> **[AI name]**　蓝色。你那天发了两张照片，后来选了第二张。

**杯子的颜色在照片里，最后选了哪只在后来的聊天里。** 插件把“最后选第二张”和那张蓝杯子的照片关联起来。下次聊到这件事，聊天模型可以同时看到照片和你的原话。

[功能](#能记住什么) · [快速体验](#快速体验) · [接入聊天](#接入聊天) · [接入记忆库](#接入记忆库) · [本人相册](#本人相册) · [本地人脸匹配](#本地人脸匹配) · [等待时间](#等待时间怎么调) · [HTTP 接入](#http-接入) · [许可证](#许可证)

## 能记住什么

| 聊天里发生的事 | 插件会做什么 |
| --- | --- |
| “上次那家咖啡店，窗边摆的是什么花？” | 结合聊天原话、照片描述、图中可读的文字和图文相似度查找旧照。问到画面细节时，可以把照片一起交给模型。 |
| 今天又拍了同一盆植物 | 用新照片查找相似的旧照。平常一次最多取一张，明确问“跟上次比有什么变化”时最多取两张。 |
| 一次发了好几张，隔几句才说“我买了第二张” | 沿着当前聊天分支往回找最近的一组照片，把补充的话关联到其中那一张。 |
| 旅行时发过一张海边照，后来又发了一次，说想搬去那里住 | 相同文件复用向量和描述，两次分享各自保留日期、原话和后续讨论。撤回一次，另一次仍可查。 |
| 想找某个月发过的照片，或核对当时聊了什么 | AI 可以主动搜索，按编号打开原图，回看随图消息、后续补充和当时的直接回复。 |
| “你觉得我适合剪短发吗？” | 本人相册可以提供你选好的近照。平时聊到“短发怎么护理”就不用翻相册。 |
| 发来一张合照，想让 AI 找到你 | 可选的本地人脸匹配会给出你可能在第几张照片、画面的哪个位置。换了衣服也可以按脸部特征比对。 |

**自动召回**适合随口聊起旧事。插件会在回复前找相关记录。线索弱时只带文字，匹配明确或需要看细节时再附照片。没有合适的记录就照常聊天。

**主动回看**适合要找某一张、看清某个细节的时候。AI 可以调用 `recall_image`，先翻一遍候选记录，再打开选中的原图。两条路径都会核对聊天照片的来源和当前分支。

只想让 AI 记住日常照片，接好聊天和检索就够了。**已有的文字记忆库、本人相册、本地人脸匹配都可以按需接入。**

## 快速体验

源码包版本为 `0.2.0`，使用 Python 3.11 或更高版本。在解压后的 `visual-memory` 目录中运行。下面用 `python3` 指代 3.11 以上版本，若系统自带版本较早，可换用 `python3.12`。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install .
python examples/chat.py
python examples/host_adapter.py
```

[第一个示例](examples/chat.py) 用红蓝色块代替两张水杯照。选图时分享记录为 `0`，发出后再补一句“最后选第二张”。换窗口查到 `post:1` 和“蓝色样图”，就走通了开头那段对话里的检索过程。编号里的 `1` 是从零开始的附件位置。

[第二个示例](examples/host_adapter.py) 把聊天记录和归档状态交给外部记忆库管理。两个示例都用临时目录，安装好依赖后可以离线运行。接真实照片时，把示例里的 `Colors` 换成图文检索模型。

## 接入聊天

Python 项目直接导入 `Plugin`，其他语言可以调用[本地 HTTP 服务](#http-接入)。下文把你已有的聊天应用称为“宿主”。宿主负责账号、消息、主模型和界面，插件负责查找照片、整理本轮可用的文字与图片。

### 1. 启动时创建实例

每个账号使用独立的私有目录和一个长期运行的插件实例，由同一个进程和事件循环管理。跨窗口共享这个实例，应用关闭时调用 `await vm.close()`。

```python
from visual_memory import Plugin

async def start_memory(root, vision, *, source=None, memory=None, media=None,
                       slm=None, face_socket=None):
    vm = Plugin(
        root, vision, source=source, memory=memory, media=media,
        slm=slm, face_socket=face_socket, zone="Asia/Shanghai",
    )
    return await vm.start()
```

先传 `root` 和 `vision` 就能用。插件自带本地文件存储、消息日志和 SQLite 图片索引。`vision` 要提供以下四项，接口见 [types.py](visual_memory/types.py)。

| 成员 | 约定 |
| --- | --- |
| `model_id` | 非空字符串，用于区分向量空间。更换向量空间时更新标识并为旧照片重建索引。 |
| `async embed_image(data, mime)` | 接收缩略图字节和 MIME 类型，返回图片向量。 |
| `async embed_text(text)` | 返回查询向量。图文向量要在同一空间、维度一致，且为有限的非零向量。 |
| `async caption(data, mime)` | 返回一段可检索的文字，写清主体、颜色、场景和看得清的关键文字。 |

项目已经有这些能力时，直接包装现有调用即可。包里也附了一个[可选适配器](visual_memory/providers.py)。运行 `python -m pip install '.[vertex]'`，配置应用默认凭据后，从 `visual_memory.providers` 导入 `VertexVision` 并传入 `project`。

#### 模型选型与替换建议

**按任务需要的能力选模型就好。** 下表右栏是我们自己使用的配置，仅供参考。你的项目里已有满足条件的小模型，就可以直接复用。

| 任务 | 需要的能力 | 我们的选型参考 |
| --- | --- | --- |
| 图文检索 | 照片和文字查询能编码到同一向量空间，既能用一句话找照片，也能用新照片找相似的旧照。 | Gemini Embedding 2（`gemini-embedding-2`） |
| 照片描述与读字 | 能看懂缩略图，用简短文字描述主体、颜色和场景，并读出照片里清晰可见的字。描述在后台完成，可以优先考虑识别效果和调用成本。 | Gemini 3.1 Flash-Lite（`gemini-3.1-flash-lite`） |
| 本人相册选图判断（可选） | 只需读懂本轮文字，判断回答时是否需要看本人的照片，稳定返回约定的 JSON。这个判断在回复前完成，优先选响应快的文字小模型。 | DeepSeek V4.1 Flash（`deepseek/deepseek-v4.1-flash-1017`） |

**照片描述和相册判断可以共用一个模型。** 选一个既能看图、又能稳定输出 JSON 的模型，分别传入照片和文字即可。已有文字分类请求时，也可以把相册判断[合并到原有请求](#本人相册)。图文检索需要支持多模态向量的接口，更换向量空间时要同步更新 `model_id` 并重建旧照片索引。

### 2. 选图时提前准备，发送后记录

- **选图**时可调用 `aid = await vm.upload(raw_bytes, filename, prewarm=True)`。已有附件服务的项目用 `media=` 接入，保存成功后调用 `await vm.prewarm(aid)`。前端调整顺序和取消选图见 [composer.mjs](examples/composer.mjs)。
- **发送成功**后，用正式消息 ID 和最终附件顺序构造 `Message`。`begin` 会登记这条消息，后台再补齐描述和索引。可以用 `await vm.status()` 查看入库进度。选完又取消的草稿不会成为一次分享。
- **后续纯文字**也交给插件。`parent_id` 要指向当前分支的上一条消息，包括中间的助手回复。插件最多回溯 12 条父消息，按图片顺序理解“第二张”。

### 3. 在主模型请求发出前合并一次

下面的 `prepare_chat()` 代表你原来的上下文准备函数。它返回历史消息、本轮原始内容、上下文里已经出现的附件 ID，以及其他召回任务额外等待的秒数。历史消息中省去本轮用户消息。

```python
from visual_memory import Message, prepend

async def build_request(vm, saved, prepare_chat):
    current = Message(**saved)
    turn = await vm.begin(current)
    try:
        history, content, seen_ids, spent_s = await prepare_chat()
        extra = await turn.finish(wire="chat", seen=seen_ids, spent=spent_s)
        messages = [*history, {"role": "user", "content": prepend(extra, content)}]
        return messages, current
    finally:
        turn.cancel()
```

`saved` 至少要有 `id`、`conversation_id`、`channel_id`。实际接入时还要传入带时区的原始 `created_at`、`text`、按顺序排列的 `attachments` 和 `parent_id`。消息 ID 在账号内唯一，`ref:` 前缀留给相册。每条消息最多 9 个附件。宿主按会话状态填写 `ordinary`、`proactive`、`archived`、`listable`，自动回看只处理有效普通聊天中的用户消息。

- 上面的 `content` 已含本轮文字和图片。如果希望插件一起组装本轮图文，改用 `await turn.content(wire="chat", seen=seen_ids, spent=spent_s)`。每轮在 `finish` 和 `content` 中选一个。
- 合并后的内容只用于这一次模型请求。保存原始消息，避免下次把召回的旧照片当作新分享。助手回复保存后，调用 `await vm.record(Message(**reply))`，其中 `role="assistant"`、`parent_id=current.id`。
- 只同步消息时调用 `vm.record`。若同一条消息已登记，`vm.begin(current, record=False)` 可跳过重复登记。仅需主动查图时，构造插件时设置 `auto_inject=False`。

### 4. 给 AI 注册主动查图工具

```python
from visual_memory import tool_schema

definition = tool_schema("chat")  # 加入主模型的工具列表

async def run_recall_image(vm, arguments, current):
    return await vm.recall_image(arguments, current=current, wire="chat")
```

`current` 使用本轮已保存的用户消息，由聊天应用传入。模型负责填写 `arguments`。工具定义和返回内容支持 `chat`、`responses`、`native`、`mcp` 四种格式。注册工具和处理结果使用同一个 `wire`，详见 [tools.py](visual_memory/tools.py) 和 [media.py](visual_memory/media.py)。

| 用途 | 模型传入的参数示例 |
| --- | --- |
| 按原话、照片内容查找 | `{"action":"search","query":"最后选第二张"}` |
| 按分享日期和记忆分组查找 | `{"action":"search","date_from":"2026-05-01","date_to":"2026-05-31","bucket_id":"travel"}` |
| 从一张照片查找相似的其他照片 | `{"action":"search","similar_to":"post:1"}` |
| 按本人相册备注查找 | `{"action":"search","person":"我","query":"侧面"}` |
| 打开搜索结果中的原图 | `{"action":"open","image_id":"post:1"}` |

`search` 返回带 `items` 的 JSON 字符串，默认 4 条、最多 6 条。日期按分享时间和 `zone` 计算，包含首尾两天。相似图搜索会排除文件内容完全相同的照片。`person="我"` 只查本人相册，可搭配 `query` 和 `limit`。`open` 返回文字和图片内容块，宿主要把图片块交给支持看图的模型。搜索后直接使用返回的 `image_id`，相册更新后重新搜索。

## 接入记忆库

照片的内容跟着文件走，**这次分享的意义跟着消息走**。比如同一张海边照，一次属于“旅行”，另一次属于“找房”。插件按文件哈希复用视觉信息，按消息 ID 和附件位置分别记录这两次分享。已有记忆库只需告诉插件，每条消息现在关联哪些记忆、哪些已经归档、原文是否仍然有效。

### 让照片跟随现有的衰减规则

把下面的对象传给 `Plugin(..., memory=Retention(db))`。示例里的 `states_for_messages` 由你的应用实现，按当前账号批量查询。记忆库使用话题、事件或笔记分组时，都可以用对应的稳定 ID 作为 `bucket_id`。

```python
from visual_memory import LinkState

class Retention:
    def __init__(self, db):
        self.db = db

    async def resolve(self, message_ids):
        rows = await self.db.states_for_messages(message_ids)
        return {
            row.message_id: LinkState(
                bucket_ids=tuple(row.group_ids),
                archived=tuple(row.archived_group_ids),
                retired=row.replaced_or_deleted,
            )
            for row in rows
        }
```

| `resolve` 返回的状态 | 自动想起 | 主动查图 |
| --- | --- | --- |
| 消息还没有分组，或至少有一个分组活跃 | 正常参与 | 可以 |
| 所属分组全部归档 | 明确问旧照，或再发同一文件时参与 | 可以按日期、分组等回查 |
| 原文已失效，`retired=True` | 排除 | 排除 |

`archived` 是 `bucket_ids` 的子集。**缺少某条 ID 表示它还没分组**，所以删除或替换过的消息要明确返回 `retired=True`。检索会同时检查照片消息和关联的补充消息。记忆库自行决定衰减和恢复时机，下一次查询直接读取新状态。

### 沿用现有聊天记录和附件

| 要接入的能力 | 宿主提供的接口 |
| --- | --- |
| `source=` 聊天记录 | 异步 `get_message(id)` 返回 `Message` 或 `None`，`is_active(id)` 判断这条消息是否仍在当前账号可见的有效分支。可另提供 `direct_reply(id)` 返回对应的助手消息。 |
| 现有消息流 | `source` 可实现异步 `scan(cursor, limit)`，按先后顺序返回 `(下一页游标, 消息列表)`。首次游标为 `None`，后续为字符串，每页最多 100 条。 |
| `media=` 附件库 | 异步 `put(raw, filename)` 保存并返回记录，`get(aid)` 读取记录，`pin(ids)` 取消附件临时过期时间。记录含 `id`、`kind="image"`、`storage_path`、`mime_type`、`created_at`、`sha256`。可提供 JPEG 预览路径 `optimized_path`。 |
| `core=` 自有图片索引 | 实现 [VisualStore](visual_memory/types.py)，用 `Plugin(root, core=store, source=..., media=...)` 接入。视觉模型和记忆可见性由这个索引管理。 |

使用 `source` 时，先把本轮消息写入宿主再调用 `begin`。附件库应提供按账号授权的本地可读路径。使用对象存储时，适配器可以准备本地副本。对照 [host_adapter.py](examples/host_adapter.py) 可以看到一条消息从活跃、归档、恢复到失效的完整过程。

**旧记录和编辑。** 默认 `new_only=True`，从首次初始化起接收新消息和新上传的照片。导入历史记录时，在首次投递前设置 `new_only=False`，按原时间和父子顺序传入消息。编辑使用新消息 ID，撤回旧消息用 `await vm.retire([old_id])`，恢复用 `await vm.restore([old_id])`。自带消息库可用 `await vm.journal.set_leaf(leaf_id)` 切换分支。重新生成回复时传 `rewrite=True`，自动召回只看原消息之前、同一会话和频道内的记录。

## 本人相册

**希望 AI 在聊发型、挑眼镜时看到你平时的样子，可以用本人相册。** 相册和聊天历史分开维护。你可以手动选几张近照，标好“正面”“侧面”“戴眼镜”，挑一张最常用的作主图。用相册选图可以省去安装人脸模型这一步。

```python
async def add_my_photo(vm, raw_bytes, note="正面"):
    aid = await vm.upload(raw_bytes, "self.jpg", prewarm=False)
    album = await vm.album.get()
    if not album["people"]:
        album["people"].append({
            "id": "user", "name": "[User name]", "aliases": [],
            "photos": [], "primary_id": aid,
        })
    album["people"][0]["photos"].append({"attachment_id": aid, "note": note})
    await vm.album.save(album)
    return aid
```

一个账号只保留本人这一个条目，最多 12 张照片。`name` 是显示名，`id` 固定为 `user`，`aliases` 留空。保存时带上读到的 `revision`，遇到 `RevisionConflict` 就重新读取并合并。自动选图时，如果用户提到了至少两个字的完整备注，优先取那张，否则优先取主图。每轮最多取一张本人照片。

**自动选图有两种接法，任选其一。**

- 接独立小模型。给 `Plugin` 传入异步函数 `slm(system, text)`，返回 JSON 对象或 JSON 字符串。模型只读任务说明和本轮文字。“我适合短发吗”返回 `{"appearance_subjects":["我"]}`，其余无需参考本人照片的情况返回 `{"appearance_subjects":[]}`。运行 `python -m pip install '.[slm]'` 后也可以用 `visual_memory.providers.ChatClassifier(endpoint, model, api_key)`，`endpoint` 填完整的 Chat Completions 地址。
- 复用已有的小模型请求。用 [appearance.augment_prompt(base, text)](visual_memory/appearance.py) 给原有 JSON 分类任务加上这个字段，再把解析后的对象交给 `await vm.begin(current, planner=result)`。这样一轮只需一次分类请求。

只接主动回看时，可以省略分类器。`recall_image` 用 `person="我"` 就能查本人相册。

## 本地人脸匹配

**发来一张新合照时，AI 怎么知道你在哪儿？** 可选的人脸匹配默认关闭。开启后，本地进程会综合几张单人照的脸部特征，再和合照里检测到的每张脸比对。匹配清楚时，聊天模型会收到类似“第 2 张照片中，从左 32%、从上 40% 的位置与用户参考照相似”的文字提示。这个步骤本身只提供位置，不附加相册原图。

| 项目 | 部署建议 |
| --- | --- |
| 运行环境 | Linux 或 macOS，Python 3.11+，支持 Unix 域套接字、`fork` 和 `SIGALRM`。工作进程与插件需要访问同一条本地套接字。 |
| 计算资源 | CPU 单线程推理，无需独立显卡。在小型服务器上，建议先为人脸进程预留 **1 个 CPU 核心、约 1 GiB 内存**。聊天服务和图片索引另计。 |
| 模型文件 | YuNet 检测人脸，SFace 提取脸部特征。两份 ONNX 权重合计约 37 MiB，下载和启动时都会校验 SHA-256。 |
| 参考照片 | 从本人相册明确选取 3 至 5 张，每张只拍本人，脸部清晰。可以选不同光线、角度和穿着。 |
| 合照 | 每张图最多处理 6 张脸。检测到更多人脸、相似度偏低或前两名太接近时，跳过这张照片的位置提示。 |

在已激活虚拟环境的终端里启动独立进程。多账号部署时，每个账号单独分配工作进程和套接字。

```bash
python -m pip install '.[face]'
FACE_DIR="$HOME/.visual-memory/face"
mkdir -p "$FACE_DIR"
chmod 700 "$FACE_DIR"
python -m visual_memory.models "$FACE_DIR/models"
python -m visual_memory.face_worker --models "$FACE_DIR/models" --socket "$FACE_DIR/score.sock"
```

聊天进程创建 `Plugin` 时传入 `face_socket=Path.home() / ".visual-memory" / "face" / "score.sock"`，其中 `Path` 从 `pathlib` 导入。相册保存好之后，再提交用户选中的附件 ID。

```python
async def set_my_references(vm, selected_ids):
    current = await vm.album.get_face_selection()
    return await vm.album.set_face_selection(current["revision"], selected_ids)
```

`selected_ids` 是 3 至 5 个不同 ID 组成的列表。传入 `[]` 关闭匹配。移除任一已选参考照也会取消整组选择。相册保存原图和选择记录，工作进程把综合人脸特征缓存在内存里，最长 6 小时，后续可从参考照重新计算。

## 等待时间怎么调

**默认优先让聊天顺畅。** 打开逐张预热后，你还在写配文时，插件就能开始算向量、找相似照片。启用人脸匹配后，找人也在这时开始。发送消息后，`begin` 启动本轮检索，宿主同时准备其他上下文，直到 `finish` 才等还没做完的任务。

默认给整轮自动召回 **600 毫秒额外等待时间**。如果其他记忆检索已经让聊天多等了 450 毫秒，传 `spent=0.45`，照片这边还可以等约 150 毫秒。`spent` 只算额外等待，并行完成的正常准备时间不用扣。到点后，本轮文字和新照片照常发送，迟到的结果不再追加到这次回复。

| 环节 | 0.2.0 默认行为 |
| --- | --- |
| 普通文字聊天 | 历史照片检索只取已经就绪的结果。带新图、明确问照片细节或要求对比时，可以用剩余时间等检索。 |
| 本人相册 | 独立外貌分类默认超时 `slm_timeout=0.5` 秒。取图与组装最多再用剩余时间中的 120 毫秒。 |
| 人脸提示 | 整轮最多使用剩余时间中的 80 毫秒，其中预留约 10 毫秒给调度。重新生成回复时只取现成结果。只发照片且其中有一张上传完成还不到 150 毫秒时，也只取现成结果。 |
| 主动查图 | `vm.recall_image` 有独立的 12 秒超时，适合明确要求查找、打开原图的场景。 |

### 怎样给检索留出更多时间

- **偏向快回复**。可以用 `Plugin(root, vision, grace=0.2)` 把总等待缩到 200 毫秒。用 `auto_inject=False` 可关闭自动补图，保留记录和主动搜索。
- **希望更多照片赶上回复**。先检查 `begin` 和 `finish` 的位置。比如组装文字记忆需要 400 毫秒，把图片检索放在这之前启动，就多了约 400 毫秒可用时间，额外等待上限仍为 600 毫秒。
- **确实想等超过 600 毫秒**。0.2.0 在 [Plugin.__init__](visual_memory/plugin.py) 里用 `min(0.6, max(0.0, grace))` 限制上限。仅传 `grace=1.2` 仍按 600 毫秒执行。使用源码安装时，可以把这里的 `0.6` 改为 `1.2`，再构造 `Plugin(root, vision, grace=1.2)`。如果外貌小模型经常需要更久，可同时设置 `slm_timeout=1.0`。

<details>
<summary>单独调节相册和人脸的等待时间</summary>

[Turn.finish](visual_memory/plugin.py) 里，`0.120` 控制相册取图，`0.080` 控制人脸等待。比如希望给人脸匹配留 200 毫秒，需要同时把这里的 `0.080` 和 [face_jobs.py](visual_memory/face_jobs.py) 的 `TURN_WAIT_S` 改为 `0.200`。分项仍然共用整轮剩余时间。

普通文字查旧照和纯图秒发的人脸匹配，各有只取就绪结果的条件。若希望这两种场景也等待，分别查看 `Turn._history` 的提前返回条件，以及 `face_jobs.begin` 里的 `FRESH_UPLOAD_S` 与 `ready_only`。调参时可以记录“找到的相关照片有多少赶上了本轮回复”和“用户多等了多久”。延长时间能让较慢的结果赶上回复，匹配标准保持不变。

</details>

改动源码后，在同一虚拟环境里重新运行安装命令并重启聊天进程。例如，启用了人脸匹配的项目可以运行 `python -m pip install '.[face]'`。

## HTTP 接入

已有非 Python 聊天后端时，可以启动 [examples/server.py](examples/server.py)，从自己的服务端调用。下面的命令在本机启动一个单账号示例，使用与快速体验相同的离线色块模型。

```bash
python -m pip install '.[http]'
export VM_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(32))')"
export VM_ALBUM_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(32))')"
export VM_DIR="$HOME/.visual-memory/data"
python examples/server.py
```

默认地址为 `http://127.0.0.1:8765`。在启动服务前把同一组凭据交给宿主后端，普通请求带 `Authorization: Bearer <VM_TOKEN>`，相册管理请求带 `X-Portrait-Token: <VM_ALBUM_TOKEN>`。浏览器只连接自己的聊天后端。

| 请求 | 用途 |
| --- | --- |
| `POST /upload` | multipart 字段 `file`，取返回的 `id`。普通聊天预热加 `X-Visual-Prewarm: 1`，相册上传省略。 |
| `POST /context` | 请求体中的 `message` 填本轮消息，取返回的 `parts` 放在当轮原始内容前。普通发送会同时登记消息。可附 `spent`、`seen`、`planner`、`rewrite`、`exclude_ids`。 |
| `POST /messages` | 直接提交一条 `Message` 的字段，用于只记录消息或补充助手回复。 |
| `GET /recall_image`、`POST /recall_image` | GET 取工具定义，POST 传 `current_id`、`arguments` 和 `wire`，读返回的 `content`。 |
| `GET /reference-album`、`PUT /reference-album` | 读取和保存完整本人相册，版本冲突时返回 409。 |
| `GET /reference-album/face-match`、`PUT /reference-album/face-match` | 读取和保存 `revision`、`attachment_ids`。 |
| `GET /status` | 查看索引、待处理消息、重试和失败数。 |

下面是一条发给 `POST /context` 的完整查询。若已经登记过同一条消息，重复传入的创建时间和字段要保持一致。

```json
{
  "message": {
    "id": "ask-01",
    "conversation_id": "new-chat",
    "channel_id": "main",
    "text": "上次最后选第二张的水杯照片是什么颜色？"
  },
  "wire": "chat"
}
```

接真实服务时，示例支持 `VM_PROVIDER=vertex` 和 `GOOGLE_CLOUD_PROJECT`，安装 `.[http,vertex]`。要在该模式下启用独立外貌判断，再安装 `.[slm]`，设置 `SLM_ENDPOINT`、`SLM_MODEL` 和可选的 `SLM_KEY`。`VM_FACE_SOCKET` 指向本地人脸进程。自有视觉服务可在 `create_app()` 里传入自己的 `vision`。已有 FastAPI 项目也可以直接挂载 [http.router](visual_memory/http.py)。

## 照片保存和传递

- 默认附件库支持 JPEG、PNG、WebP、GIF，单张上限 8 MiB、3500 万像素。原图保留在附件库。聊天自动补图优先用长边不超过 1600 像素的预览，主动 `open` 读取原图。
- 图片向量和描述使用长边不超过 768 像素的缩略图。使用外部视觉服务时，开启预热会在选图上传后就发送缩略图计算向量，正式发送后才生成描述。聊天模型收到哪些照片，取决于宿主组装的本轮请求和主动查图结果。
- 本地人脸进程通过 Unix 套接字接收参考照和待匹配照片。独立外貌分类器只读取本轮文字。两项功能可以分别开启。
- 默认消息日志保存普通聊天消息和父子关系。传入 `source` 后，日志保存 ID、任务和游标，原文从宿主读取。图片索引仍保存随图文字和关联补充。
- 默认附件库会固定已入库和已入册的照片。宿主定期调用 `await vm.media.sweep()` 可清理超过七天的未固定草稿。撤回分享和移出相册只改变引用，文件清理由附件库管理。

## 接入后怎么检查

在新会话发两张不同的照片，再说“最后选第二张”。等 `status` 里的 `sync.queue` 归零，换个窗口询问。检查模型收到的上下文中是否有第二张的编号、补充原话和正确的图片。接着撤回原消息，同一个编号应当打不开。恢复后可以再次打开。

源码附带回归测试。

```bash
python -m pip install '.[test]'
python -m pytest -q
# 使用浏览器上传示例时另跑此项，需要 Node.js 20+
node --test tests/composer.test.mjs
```

## 许可证

本项目采用 [PolyForm Noncommercial License 1.0.0](LICENSE)。欢迎大家为个人兴趣、学习等非商业目的部署、修改和分享。用于商业产品或收费服务前，请另行取得商业授权。

分发原版或修改版时，请随附许可证全文或[官方链接](https://polyformproject.org/licenses/noncommercial/1.0.0)，并保留随软件提供的 `Required Notice:` 声明。第三方依赖和模型权重遵循各自的许可证。

## 参考与致谢

- 感谢 [Riho 的照片记忆技术文章](https://rihoapp.com/research/photo-memory)。这里借鉴的是**把照片内容和每次分享分开记录**的思路，让同一张照片在不同对话里各自保留当时的语境。
- 感谢 [Ombre Brain](https://github.com/P0luz/Ombre-Brain)。我们最初接入的长期记忆库建立在它的基础上。这个版本通过 `MemoryPort` 读取记忆状态，接入时可以沿用自己的记忆库和衰减规则。
- 感谢 [OpenCV Zoo](https://github.com/opencv/opencv_zoo) 提供本地部署视觉小模型。启用本地人脸匹配后，插件用 [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) 定位人脸，用 [SFace](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface) 提取脸部特征，再与本人的参考照比对。
