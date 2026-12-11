"""梗雷达公共配置、数据库和统一查梗入口。"""
import datetime
import json
import os
import re
import sqlite3

HERE = os.path.dirname(os.path.abspath(__file__))


def _load_env_file(path):
    """读取简单的 KEY=VALUE .env 文件；已存在的系统环境变量优先。"""
    try:
        with open(path, encoding="utf-8-sig") as file:
            lines = file.readlines()
    except OSError:
        return
    for raw_line in lines:
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if value[:1] == value[-1:] and value[:1] in {"'", '"'}:
            value = value[1:-1]
        if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key):
            os.environ.setdefault(key, value)


_load_env_file(os.path.join(HERE, ".env"))


def _env_int(name, default):
    value = int(os.environ.get(name, str(default)))
    if value < 1:
        raise ValueError(f"{name} 必须是大于等于 1 的整数")
    return value


def _env_path(name, default):
    value = os.path.expanduser(os.environ.get(name, default))
    return value if os.path.isabs(value) else os.path.normpath(os.path.join(HERE, value))


SEARCH_MODE = os.environ.get("MEME_SEARCH_MODE", "deepseek").strip().lower()
DB_FILE = _env_path("MEME_DB_PATH", "data/memes.db")
LOG_FILE = _env_path("MEME_LOG_PATH", "data/log.jsonl")
SEEN_FILE = _env_path("MEME_SEEN_PATH", "data/seen.json")
SEED_FILE = _env_path("MEME_SEED_PATH", "seed_memes.json")
MIN_TERM_LEN = _env_int("MEME_MIN_TERM_LEN", 2)
MAX_PICK = _env_int("MEME_MAX_PICK", 8)
MAX_CANDIDATES = _env_int("MEME_MAX_CANDIDATES", 1500)
HOOK_MAX_ITEMS = _env_int("MEME_HOOK_MAX_ITEMS", 2)
SEEN_KEEP_SECONDS = _env_int("MEME_SEEN_KEEP_DAYS", 14) * 86400
CANDIDATE_KEEP_DAYS = _env_int("MEME_CANDIDATE_KEEP_DAYS", 30)
REQUEST_TIMEOUT = _env_int("MEME_REQUEST_TIMEOUT", 120)
TAVILY_MAX_RESULTS = _env_int("MEME_TAVILY_MAX_RESULTS", 4)

SCHEMA = """
CREATE TABLE IF NOT EXISTS candidates (
  title TEXT PRIMARY KEY, sources TEXT, first_seen TEXT, last_seen TEXT,
  hits INTEGER DEFAULT 1, digested INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS memes (
  id INTEGER PRIMARY KEY, name TEXT UNIQUE, aliases TEXT, meaning TEXT,
  origin TEXT, example TEXT, links TEXT, added_by TEXT, added_at TEXT);
"""


def now_str():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def log(entry):
    try:
        os.makedirs(os.path.dirname(LOG_FILE), exist_ok=True)
        entry["t"] = now_str()
        with open(LOG_FILE, "a", encoding="utf-8") as file:
            file.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except OSError:
        pass


def _seed_values(item):
    if not isinstance(item, dict) or not str(item.get("name") or "").strip():
        raise ValueError("种子库每一项都必须包含非空 name")
    aliases = item.get("aliases") or []
    if not isinstance(aliases, list):
        raise ValueError(f"种子 {item['name']} 的 aliases 必须是数组")
    name = str(item["name"]).strip()
    clean_aliases = [
        str(alias).strip() for alias in aliases
        if str(alias).strip() and str(alias).strip() != name
    ]
    return (
        name,
        json.dumps(clean_aliases, ensure_ascii=False),
        str(item.get("meaning") or "").strip(),
        str(item.get("origin") or "").strip(),
        str(item.get("example") or "").strip(),
    )


def import_seed(conn, path=None):
    """导入 JSON 种子库；同名条目跳过，不覆盖用户已有内容。"""
    seed_path = path or SEED_FILE
    if not os.path.exists(seed_path):
        return 0, 0
    with open(seed_path, encoding="utf-8-sig") as file:
        items = json.load(file)
    if not isinstance(items, list):
        raise ValueError("seed_memes.json 顶层必须是 JSON 数组")

    imported = skipped = 0
    for index, item in enumerate(items, 1):
        try:
            values = _seed_values(item)
        except ValueError as exc:
            raise ValueError(f"种子库第 {index} 项无效：{exc}") from None
        cursor = conn.execute(
            "INSERT OR IGNORE INTO memes "
            "(name, aliases, meaning, origin, example, links, added_by, added_at) "
            "VALUES (?,?,?,?,?,'[]','seed',?)",
            (*values, now_str()),
        )
        imported += cursor.rowcount
        skipped += 1 - cursor.rowcount
    conn.commit()
    return imported, skipped


def db():
    """初始化数据库；新建库时自动导入随项目附带的种子梗。"""
    new_db = not os.path.exists(DB_FILE) or os.path.getsize(DB_FILE) == 0
    os.makedirs(os.path.dirname(DB_FILE), exist_ok=True)
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    if new_db:
        import_seed(conn)
    return conn


def chat(prompt, timeout=REQUEST_TIMEOUT):
    """候选筛选等非联网模型调用，返回 (正文, usage, 来源链接)。"""
    from providers import deepseek_chat, gemini_chat, openai_chat

    if SEARCH_MODE == "deepseek":
        text, usage, links, _ = deepseek_chat(prompt, web=False, timeout=timeout)
    elif SEARCH_MODE == "gemini":
        text, usage, links, _ = gemini_chat(prompt, web=False, timeout=timeout)
    elif SEARCH_MODE == "tavily":
        text, usage, links, _ = openai_chat(prompt, timeout=timeout)
    else:
        raise RuntimeError("MEME_SEARCH_MODE 只能是 deepseek、gemini 或 tavily")
    return text, usage, links


def parse_json(text):
    """从模型正文中提取第一个 JSON 对象或数组，容忍代码围栏和尾随说明。"""
    match = re.search(r"```(?:json)?\s*(.*?)```", text or "", re.S)
    text = match.group(1) if match else (text or "")
    starts = [index for index in (text.find("{"), text.find("[")) if index >= 0]
    if not starts:
        return None
    try:
        value, _ = json.JSONDecoder().raw_decode(text[min(starts):])
        return value
    except json.JSONDecodeError:
        return None


LOOKUP_PROMPT = """请结合下面的联网搜索结果，分析中文互联网说法「{term}」。{hint}

【搜索结果】
{context}

判断它是不是一个网络梗/流行语（会被网友反复拿来套用的说法），而不只是一条新闻事件或普通词。
只输出一个 JSON：
{{"is_meme": true/false,
 "name": "梗最常见的写法",
 "aliases": ["别的常见写法/变体，没有就空数组，不要放单字"],
 "meaning": "什么意思、怎么用，60字内",
 "origin": "出处和走红时间，60字内",
 "example": "一句典型用法"}}"""

NATIVE_LOOKUP_PROMPT = """请使用本次请求提供的原生联网搜索工具，调查中文互联网说法「{term}」。{hint}
必须先搜索近期网页资料，不要仅凭训练记忆回答。判断它是不是会被网友反复套用的网络梗/流行语，
而不只是一条新闻事件或普通词。只输出一个 JSON，不要输出 Markdown 代码围栏：
{{"is_meme": true/false,
 "name": "梗最常见的写法",
 "aliases": ["别的常见写法/变体，没有就空数组，不要放单字"],
 "meaning": "什么意思、怎么用，60字内",
 "origin": "出处和走红时间，60字内",
 "example": "一句典型用法"}}"""


def _normalize_info(info, links):
    if not isinstance(info, dict):
        return None
    name = str(info.get("name") or "").strip()
    aliases = info.get("aliases") or []
    if not isinstance(aliases, list):
        aliases = []
    return {
        "is_meme": info.get("is_meme") is True or str(info.get("is_meme")).lower() == "true",
        "name": name,
        "aliases": [
            str(alias).strip() for alias in aliases
            if len(str(alias).strip()) >= MIN_TERM_LEN and str(alias).strip() != name
        ],
        "meaning": str(info.get("meaning") or "").strip(),
        "origin": str(info.get("origin") or "").strip(),
        "example": str(info.get("example") or "").strip(),
        "links": links[:3],
    }


def lookup(term, hint=""):
    """联网查一个说法，返回 (整理后的 dict 或 None, usage)。"""
    from providers import deepseek_chat, gemini_chat, openai_chat, tavily_search

    term = str(term or "").strip()
    if not term:
        raise ValueError("查梗关键词不能为空")
    hint_text = f"线索：{hint}" if hint else ""

    if SEARCH_MODE == "tavily":
        context, links = tavily_search(
            f"{term} 是什么梗 网络用语", max_results=TAVILY_MAX_RESULTS, timeout=30
        )
        prompt = LOOKUP_PROMPT.format(term=term, hint=hint_text, context=context or "（无搜索结果）")
        text, usage, _, _ = openai_chat(prompt, timeout=REQUEST_TIMEOUT)
    else:
        prompt = NATIVE_LOOKUP_PROMPT.format(term=term, hint=hint_text)
        if SEARCH_MODE == "deepseek":
            text, usage, links, searched = deepseek_chat(prompt, web=True, timeout=REQUEST_TIMEOUT)
        elif SEARCH_MODE == "gemini":
            text, usage, links, searched = gemini_chat(prompt, web=True, timeout=REQUEST_TIMEOUT)
        else:
            raise RuntimeError("MEME_SEARCH_MODE 只能是 deepseek、gemini 或 tavily")
        if not searched:
            raise RuntimeError("模型本次未执行联网搜索，结果未入库；请重试或切换到 Tavily 模式")

    return _normalize_info(parse_json(text), links), usage


def save_meme(conn, info, added_by="manual"):
    """入库；同名已存在就更新。返回条目 id。"""
    clean = _normalize_info(info, info.get("links") or [])
    if not clean or not clean["name"]:
        raise ValueError("梗条目至少需要非空 name")
    conn.execute(
        "INSERT INTO memes (name, aliases, meaning, origin, example, links, added_by, added_at) "
        "VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET aliases=excluded.aliases, "
        "meaning=excluded.meaning, origin=excluded.origin, example=excluded.example, "
        "links=excluded.links, added_by=excluded.added_by, added_at=excluded.added_at",
        (clean["name"], json.dumps(clean["aliases"], ensure_ascii=False), clean["meaning"],
         clean["origin"], clean["example"], json.dumps(clean["links"], ensure_ascii=False),
         added_by, now_str()),
    )
    conn.commit()
    return conn.execute("SELECT id FROM memes WHERE name=?", (clean["name"],)).fetchone()[0]


def known_terms(conn):
    terms = []
    for row in conn.execute("SELECT name, aliases FROM memes"):
        terms.append(row["name"])
        try:
            terms.extend(json.loads(row["aliases"] or "[]"))
        except json.JSONDecodeError:
            pass
    return terms
