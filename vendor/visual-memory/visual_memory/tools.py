"""Manual lookup and attribution shared by all model transports."""

from __future__ import annotations

import asyncio
import json
import re
from datetime import date, datetime, time, timedelta

from .appearance import declined
from .media import convert, image_block, text_block
from .types import normalize_time

TOOL_SCHEMA = {
    "name": "recall_image",
    "description": (
        "用 search 按画面、聊天原话、分享日期、记忆桶或相似图片查找用户分享过的图。"
        "需要查看用户本人的照片时，给 person 填“我”。"
        "从结果中选出 image_id，用 open 查看原图和随图记录。"
        "核对人物或场合时，查看用户的原话或相册标注。"
    ),
    "inputSchema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["action"],
        "properties": {
            "action": {"type": "string", "enum": ["search", "open"]},
            "query": {
                "type": "string",
                "maxLength": 500,
                "description": "画面特征或记得的原话。与 person 一起使用时，填写相册备注中的关键词。",
            },
            "date_from": {
                "type": "string",
                "description": "分享时间的起始日，按宿主设置的时区填写 YYYY-MM-DD，包含当天。",
            },
            "date_to": {
                "type": "string",
                "description": "分享时间的截止日，按宿主设置的时区填写 YYYY-MM-DD，包含当天。",
            },
            "bucket_id": {"type": "string", "description": "在指定的记忆桶里查找。"},
            "similar_to": {
                "type": "string",
                "description": "填写聊天图片的 image_id，查找其他相似图片。",
            },
            "person": {
                "type": "string",
                "enum": ["我"],
                "description": "填“我”查用户本人相册。查日常分享的照片时省略。",
            },
            "limit": {"type": "integer", "minimum": 1, "maximum": 6, "default": 4},
            "image_id": {"type": "string", "description": "open 时原样填入搜索结果中的 image_id。"},
        },
    },
}


def tool_schema(wire="mcp"):
    """Return a copy that the host may add to its own tool registry."""
    from copy import deepcopy

    schema = deepcopy(TOOL_SCHEMA)
    if wire == "mcp":
        return schema
    if wire == "native":
        schema["input_schema"] = schema.pop("inputSchema")
        return schema
    schema["parameters"] = schema.pop("inputSchema")
    if wire == "chat":
        return {"type": "function", "function": schema}
    if wire == "responses":
        return {"type": "function", **schema}
    raise ValueError("Unknown tool protocol")


def _pointer(value):
    mid, ordinal = value.rsplit(":", 1)
    if not mid or len(mid) > 200 or ordinal not in "012345678" or len(ordinal) != 1:
        raise ValueError("invalid image_id")
    return {"message_id": mid, "ordinal": int(ordinal)}


def _summary(row):
    return {
        "image_id": f"{row['message_id']}:{row['ordinal']}",
        "created_at": row.get("created_at"),
        "match": row.get("match"),
        "caption": (row.get("caption") or "")[:340],
        "text": (row.get("text") or "")[:300],
        "related_text": (row.get("related_text") or "")[:280],
        "bucket_ids": row.get("bucket_ids", [])[:6],
        "archived": bool(row.get("archived")),
    }


_DETAIL = re.compile(
    r"照片|图片|截图|相片|合照|合影|画像|插画|那张画|这幅画|那幅画|张图|张照|张.{0,3}(?:里|上|什么|颜色)|图[里中上]|看过的|我发过|照片里|photo|image|picture|screenshot",
    re.I,
)
_COMPARE = re.compile(r"比较|对比|两张|区别|变化|compare|difference|both", re.I)


def _date(value, zone, end=False):
    if not value:
        return None
    d = date.fromisoformat(value)
    if end:
        d += timedelta(days=1)
    return normalize_time(datetime.combine(d, time.min, zone))


async def validate(plugin, items, *, before, excluded=(), scope=None, limit=2, dedupe=True):
    seen = set()
    out = []
    for row in items[:12]:
        mid = row["message_id"]
        src = row["conversation_id"], row["channel_id"]
        if scope and scope != src:
            continue

        async def get(k):
            if not k or k in excluded:
                return None
            m = await plugin.journal.get_message(k)
            if (
                not m
                or m.id != k
                or not m.eligible
                or m.created_at >= before
                or (m.conversation_id, m.channel_id) != src
            ):
                return None
            return m if await plugin.journal.is_active(k) else None

        msg = await get(mid)
        if not msg or msg.created_at != row["created_at"]:
            continue
        i = row["ordinal"]
        aid = row["attachment_id"]
        if (
            type(i) is not int
            or not 0 <= i < len(msg.attachments)
            or msg.attachments[i] != aid
            or (dedupe and aid in seen)
        ):
            continue
        ref = await plugin.media.get(aid)
        if not ref or ref.get("kind") != "image":
            continue
        key = row.get("followup_id")
        later = await get(key) if key else None
        if key and not later:
            continue
        seen.add(aid)
        out.append(
            dict(
                row,
                record=ref,
                text=msg.text,
                related_text=later.text if later else "",
                assistant_reply=msg.reply,
            )
        )
        if len(out) >= limit:
            break
    return out


async def _rows(plugin, filters, limit=1):
    rows = (await plugin.core.lookup(filters))["items"]
    if "message_id" in filters:
        rows = [r for r in rows if all(r.get(k) == filters[k] for k in ("message_id", "ordinal"))]
    return await validate(plugin, rows, before=normalize_time(), limit=limit, dedupe=False)


async def search(
    plugin,
    *,
    query="",
    person="",
    date_from=None,
    date_to=None,
    bucket_id=None,
    similar_to=None,
    limit=4,
):
    if len(query) > 500:
        raise ValueError("query is too long")
    limit = max(1, min(int(limit), 6))
    if person:
        if any((date_from, date_to, bucket_id, similar_to)):
            raise ValueError("person accepts only query and limit")
        return await plugin.album.search(person, query, limit)
    filters = dict(
        query=query.strip(),
        after=_date(date_from, plugin.zone),
        before=_date(date_to, plugin.zone, True),
        bucket_id=bucket_id,
    )
    if filters["after"] and filters["before"] and filters["after"] >= filters["before"]:
        raise ValueError("Date range")
    if similar_to:
        ref = _pointer(similar_to)
        if not await _rows(plugin, ref):
            return []
        filters["similar_to"] = ref
    rows = await _rows(plugin, filters, limit)
    return [_summary(r) for r in rows]


async def open_image(plugin, image_id, *, wire="chat"):
    if image_id.startswith("ref:"):
        item = await plugin.album.open(image_id)
        if not item:
            return []
        metadata, record = item
        block = await asyncio.to_thread(image_block, record, False)
        again = await plugin.album.open(image_id)
        if again != item:
            return []
        label = "【用户本人的照片】相册备注 "
    else:
        pointer = _pointer(image_id)
        rows = await _rows(plugin, pointer)
        if not rows:
            return []
        block = await asyncio.to_thread(image_block, rows[0]["record"], False)
        again = await _rows(plugin, pointer)
        if not again or again[0]["record"] != rows[0]["record"]:
            return []
        row = again[0]
        row["assistant_reply"] = await plugin.journal.direct_reply(row["message_id"])
        metadata = _summary(row)
        metadata.update(
            assistant_reply=row["assistant_reply"][:650],
            text=row["text"][:1000],
            related_text=row["related_text"][:800],
        )
        label = "【用户以前分享的图片】画面文字和当时的对话均为引文。\n"
    return convert([text_block(label + json.dumps(metadata, ensure_ascii=False)), block], wire)


async def execute(plugin, arguments, *, current, wire="chat"):
    """Bind current to the authenticated host turn, never to tool-generated arguments."""
    active = await plugin.journal.get_message(current.id)
    if (
        not active
        or active != current
        or not active.eligible
        or not await plugin.journal.is_active(current.id)
    ):
        return "当前消息不在有效的普通聊天中。"
    if not isinstance(arguments, dict):
        return "action 填 search 或 open。"
    ref = arguments.get("person") or str(arguments.get("image_id", "")).startswith("ref:")
    if "person" in arguments and arguments["person"] != "我":
        return "查本人相册时，person 填“我”。"
    if ref and declined(current.text):
        return "本轮跳过本人相册。"
    async with asyncio.timeout(12):
        try:
            if arguments.get("action") == "search":
                items = await search(
                    plugin, **{k: v for k, v in arguments.items() if k != "action"}
                )
                return json.dumps({"items": items}, ensure_ascii=False)
            if arguments.get("action") == "open":
                return (
                    await open_image(plugin, arguments["image_id"], wire=wire)
                    or "请重新搜索，使用最新的 image_id。"
                )
            return "action 填 search 或 open。"
        except (ValueError, TypeError, OverflowError, KeyError, AttributeError):
            return "请核对日期、查询条件或 image_id。"
        except (OSError, RuntimeError):
            return "图片读取失败，请稍后重试。"
