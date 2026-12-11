# 梗雷达（meme-radar）

一个轻量的中文互联网梗库：定时收集公开热榜候选，联网查证新梗，并在 Claude Code 提问时自动补充相关梗的含义和出处。

适合 Claude Code、AI 聊天和中文互联网冲浪玩家。项目只使用 Python 标准库，不需要安装模型 SDK。

## 功能

- **本地梗库**：SQLite 存储名称、别名、释义、出处、例句和来源链接。
- **自带 78 条种子梗**：首次新建数据库时自动导入，不用从空库开始。
- **三种联网查梗方式**：DeepSeek 原生搜索、Gemini 原生搜索、Tavily＋任意 OpenAI 兼容模型。
- **热榜候选池**：抓取今日热榜、B 站热搜和 Linux.do 标题，定期筛选疑似新梗。
- **Claude Code hook**：用户输入命中梗名或别名时注入背景资料；同一对话不重复提醒。
- **命令行工具**：支持查询、列表、联网查梗、手动添加和种子导入。

## 工作原理

```text
fetch.py   公开热榜 → candidates 候选池
digest.py  候选池 → 模型筛选 → 联网查证 → memes 梗库
meme.py    手动查询 / 联网查梗 / 添加 / 导入种子
meme_hook.py  Claude Code 用户输入 → 本地匹配 → additionalContext
```

hook 的匹配过程完全在本地进行，不会把整段用户提问发送给模型或搜索服务。只有主动执行 `lookup`、运行 `digest.py` 时才会调用所选 API。

## 快速开始

### 1. 准备环境

需要 Python 3.9 或更高版本。Linux.do 抓取依赖系统 `curl`；不抓这个来源时不需要额外配置。

```bash
git clone https://github.com/leiiiyurong/meme-radar.git
cd meme-radar
python -m venv .venv
```

激活虚拟环境：

```bash
# macOS / Linux
source .venv/bin/activate

# Windows PowerShell
.venv\Scripts\Activate.ps1
```

项目没有第三方 Python 依赖，以下命令可直接完成标准安装流程：

```bash
python -m pip install -r requirements.txt
```

### 2. 创建配置文件

```bash
# macOS / Linux
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

`.env` 已被 `.gitignore` 忽略。只需填写所选模式的 key，其他模式的 key 可以留空。

### 3. 初始化本地梗库

```bash
python meme.py init
```

默认创建 `data/memes.db`，并自动导入项目附带的 78 条 `seed_memes.json`。数据库目录不存在时会自动创建；种子文件缺失时也能建立空库，不会报错。

即使暂时不配置任何 API key，也可以使用本地功能：

```bash
python meme.py find 抽象
python meme.py list
```

## 查梗模式

| `MEME_SEARCH_MODE` | 方案 | 需要的 key | 特点 |
|---|---|---|---|
| `deepseek` | Plan A：原生搜索 | `DEEPSEEK_API_KEY` | 单 key，默认推荐 |
| `gemini` | Plan A：原生搜索 | `GEMINI_API_KEY` | 单 key，使用 Google Search grounding |
| `tavily` | Plan B：外挂搜索 | `TAVILY_API_KEY`＋`OPENAI_API_KEY` | 模型服务可自由替换 |

原生模式会检查响应中的实际搜索记录。如果模型本次没有联网，程序会报“未执行联网搜索”，不会把仅凭模型记忆生成的内容入库。原生模式失败后不会自动切换 Tavily，以免产生意外的另一项 API 消耗。

### Plan A：DeepSeek 原生搜索

在 `.env` 中填写：

```dotenv
MEME_SEARCH_MODE=deepseek
DEEPSEEK_API_KEY=你的_DeepSeek_API_key
DEEPSEEK_MODEL=deepseek-flash
DEEPSEEK_THINKING=false
```

`deepseek-flash` 是当前默认模型；`DEEPSEEK_THINKING=false` 使用普通联网搜索。改成 `true` 可启用深度思考搜索，但 token 消耗通常更高。

**成本说明：DeepSeek 模型调用过程中触发的原生搜索、图片搜索和网页抓取，工具调用本身免费，只按模型 token 用量计费。** 搜索结果会进入模型上下文，因此搜索资料对应的输入 token 仍会计费。本项目不会调用按次收费的独立 Search／Fetch API。

官方价格与计费规则：

- [DeepSeek 模型与价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)
- [DeepSeek 联网工具](https://api-docs.deepseek.com/zh-cn/guides/web_tools/)

### Plan A：Gemini 原生搜索

```dotenv
MEME_SEARCH_MODE=gemini
GEMINI_API_KEY=你的_Gemini_API_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

默认使用低价、低延迟的 `gemini-3.5-flash-lite`，支持原生 Google Search grounding。账号支持其他模型时，可直接用 `GEMINI_MODEL` 覆盖，不需要修改代码。

**Gemini 与 DeepSeek 的计费规则不同**：除了模型 token，Google Search grounding 可能按搜索查询单独收费，免费额度和价格取决于账号层级及模型。使用前请查看 [Gemini API 价格](https://ai.google.dev/gemini-api/docs/pricing) 和 [Google Search grounding 文档](https://ai.google.dev/gemini-api/docs/google-search)。

### Plan B：Tavily＋OpenAI 兼容模型

```dotenv
MEME_SEARCH_MODE=tavily
TAVILY_API_KEY=你的_Tavily_API_key
OPENAI_API_KEY=你的模型服务_API_key
OPENAI_BASE_URL=https://api.deepseek.com
OPENAI_MODEL=deepseek-flash
```

上面以 DeepSeek 的 OpenAI 兼容接口为例，因此 `OPENAI_API_KEY` 也需要填写对应的 DeepSeek key。使用其他服务时，同时替换 base URL、模型名和 key 即可。

此模式先由 Tavily 搜索并整理上下文，再交给模型输出统一 JSON，适合原生搜索不可用或想自由组合模型与搜索服务的情况。

## 命令行用法

```bash
# 初始化数据库；新库自动导入种子
python meme.py init

# 按名称、别名或释义搜索本地库
python meme.py find 关键词

# 列出全部梗
python meme.py list

# 联网查证；判断为梗则自动入库
python meme.py lookup "说法" "可选线索"

# 不联网，手动添加或更新
python meme.py add "梗名" "意思和用法" "出处" "可选例句" "别名1|别名2"

# 导入默认种子库，或指定另一个 JSON 文件
python meme.py import-seed
python meme.py import-seed path/to/seed_memes.json
```

种子导入使用“同名跳过”策略，不会覆盖你已经修改过的条目。`lookup` 和自动查梗的同名更新则会刷新释义、出处、例句、别名和来源。

## 接入 Claude Code

在 Claude Code 的 `settings.json` 中加入 `UserPromptSubmit` hook。用户级配置通常位于 `~/.claude/settings.json`，也可以只写入某个项目的 `.claude/settings.json`。

macOS／Linux 示例：

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "python3 \"/absolute/path/meme-radar/meme_hook.py\""
          }
        ]
      }
    ]
  }
}
```

Windows 示例（JSON 中使用正斜杠更方便）：

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "python \"D:/path/to/meme-radar/meme_hook.py\""
          }
        ]
      }
    ]
  }
}
```

把路径换成项目的绝对路径。如果系统中有多个 Python，请使用解释器的绝对路径。

hook 默认每次最多补充 2 条梗，同一对话中同一条梗只提醒一次，提醒记录保留 14 天。第一次运行也会自动初始化数据库和导入种子。hook 出错时静默退出，不阻断 Claude Code。

## 定时抓取热梗

Linux／macOS 可执行 `crontab -e`，参考下面的配置。先替换项目路径和虚拟环境中的 Python 路径：

```cron
# 每天 08:17、20:17 抓取公开热榜候选，不调用付费 API
17 8,20 * * * cd /absolute/path/meme-radar && /absolute/path/meme-radar/.venv/bin/python fetch.py >> data/cron.log 2>&1

# 每三天 09:23 筛选候选并联网查证
23 9 */3 * * cd /absolute/path/meme-radar && /absolute/path/meme-radar/.venv/bin/python digest.py >> data/cron.log 2>&1
```

Windows 可用“任务计划程序”执行相同的 `python fetch.py` 和 `python digest.py` 命令。单个来源抓取失败不会阻止其他来源；详细运行记录写入 `data/log.jsonl`。

## 常用环境变量

所有相对路径都以项目根目录为基准，因此 Claude Code 从其他工作目录调用 hook 也能找到同一份数据。

| 变量 | 默认值 | 用途 |
|---|---|---|
| `MEME_SEARCH_MODE` | `deepseek` | `deepseek`／`gemini`／`tavily` |
| `MEME_DB_PATH` | `data/memes.db` | SQLite 数据库路径 |
| `MEME_LOG_PATH` | `data/log.jsonl` | 运行日志路径 |
| `MEME_SEEN_PATH` | `data/seen.json` | hook 去重状态路径 |
| `MEME_SEED_PATH` | `seed_memes.json` | 种子库路径 |
| `MEME_REQUEST_TIMEOUT` | `120` | 模型请求超时秒数 |
| `MEME_MIN_TERM_LEN` | `2` | 参与匹配的最短梗名／别名长度 |
| `MEME_MAX_PICK` | `8` | 每轮最多查证的候选数 |
| `MEME_MAX_CANDIDATES` | `1500` | 每轮送给筛选模型的最大候选数 |
| `MEME_CANDIDATE_KEEP_DAYS` | `30` | 候选保留天数 |
| `MEME_HOOK_MAX_ITEMS` | `2` | 单次 hook 最多补充条数 |
| `MEME_SEEN_KEEP_DAYS` | `14` | 对话提醒记录保留天数 |
| `MEME_TAVILY_MAX_RESULTS` | `4` | 每次 Tavily 搜索最大结果数 |

各供应商的 base URL、模型名、key 和输出 token 上限见 `.env.example`。

## 种子库格式

`seed_memes.json` 是可直接阅读的 UTF-8 JSON 数组，每条只包含：

```json
{
  "name": "梗名",
  "aliases": ["别名"],
  "meaning": "意思和用法",
  "origin": "出处",
  "example": "通用例句"
}
```

仓库不包含 `memes.db`、运行日志、对话提醒状态或任何真实 API key。请勿把自己的 `.env` 和本地数据库提交到公开仓库。

## 常见问题

**提示模型没有执行联网搜索？** 原生搜索由模型自主决定，API 不能强制每次调用。直接重试，或切换到 `tavily` 模式。程序会拒绝保存没有实际搜索记录的结果。

**模型返回了内容但没有入库？** 只有 `is_meme=true` 且包含非空 `name` 才会自动入库；也可以用 `add` 手动添加。

**Linux.do 抓取失败？** 确认系统安装了 `curl`。该来源失败不影响今日热榜和 B 站候选抓取。

**hook 没有反应？** 先用 `python meme.py find 梗名` 确认本地库有条目，再检查 hook 的 Python 和项目路径。梗名或别名至少要达到 `MEME_MIN_TERM_LEN`。

## 项目结构

```text
common.py          配置、数据库、种子导入、统一查梗入口
providers.py       DeepSeek / Gemini / Tavily / OpenAI 兼容适配器
fetch.py           公开热榜候选抓取
digest.py          候选筛选和自动查证
meme.py            命令行工具
meme_hook.py       Claude Code UserPromptSubmit hook
seed_memes.json    78 条初始梗库
.env.example       完整配置模板
requirements.txt   依赖说明（仅标准库）
tests/             不调用真实 API 的离线测试
```

运行测试：

```bash
python -m unittest discover -s tests -v
```
