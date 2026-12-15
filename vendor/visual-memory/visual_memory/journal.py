"""Durable admission and delivery of eligible visual-memory events."""

from __future__ import annotations

import asyncio
import json
import logging
import re
import sqlite3
import time
from datetime import datetime
from pathlib import Path
from typing import Protocol

from .types import Message


class Source(Protocol):
    async def get_message(self, message_id: str) -> Message | None: ...
    async def is_active(self, message_id: str) -> bool: ...


class Journal:
    """SQLite journal; external source adapters remain authoritative when supplied."""

    def __init__(self, root: Path, media, core, encode, *, source=None, new_only: bool = True):
        self.root, self.media, self.core, self.encode, self.source = (
            Path(root),
            media,
            core,
            encode,
            source,
        )
        self.root.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(self.root / "journal.sqlite3", isolation_level=None, timeout=1)
        self._drain_lock = asyncio.Lock()
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, body TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, kind TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
          due REAL NOT NULL DEFAULT 0, deadline REAL NOT NULL, error TEXT);
        CREATE TABLE IF NOT EXISTS stats(key TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        """)
        self.db.execute("INSERT OR IGNORE INTO settings VALUES('started',?)", (str(time.time()),))
        self.started = float(
            self.db.execute("SELECT value FROM settings WHERE key='started'").fetchone()[0]
        )
        self.new_only = new_only
        self._task: asyncio.Task | None = None
        self._closed = False

    async def get_message(self, message_id):
        if self.source is not None:
            return await self.source.get_message(message_id)
        row = self.db.execute("SELECT body FROM messages WHERE id=?", (message_id,)).fetchone()
        return _decode(row[0]) if row else None

    async def is_active(self, message_id):
        row = self.db.execute("SELECT active FROM messages WHERE id=?", (message_id,)).fetchone()
        if row and not row[0]:
            return False
        return bool(await self.source.is_active(message_id)) if self.source else bool(row)

    async def direct_reply(self, mid):
        original = await self.get_message(mid)
        if not original or not original.eligible or not await self.is_active(mid):
            return ""
        if self.source is not None:
            if not hasattr(self.source, "direct_reply"):
                return original.reply[:650]
            reply = await self.source.direct_reply(mid)
            candidates = [reply] if reply else []
        else:
            candidates = [
                _decode(row[0])
                for row in self.db.execute(
                    """
                SELECT body FROM messages WHERE active=1 AND body!=''
                AND json_extract(body,'$.parent_id')=? AND json_extract(body,'$.role')='assistant'
                ORDER BY rowid DESC LIMIT 16""",
                    (mid,),
                )
            ]
        for reply in candidates:
            if (
                reply.parent_id == mid
                and reply.role == "assistant"
                and reply.ordinary
                and not reply.proactive
                and not reply.archived
                and reply.listable
                and (reply.conversation_id, reply.channel_id)
                == (original.conversation_id, original.channel_id)
                and await self.is_active(reply.id)
            ):
                return reply.text[:650]
        return original.reply[:650]

    def _kind(self, m):
        if not m.eligible:
            return None
        if self.new_only and datetime.fromisoformat(m.created_at).timestamp() < self.started:
            return None
        if m.attachments:
            return "image"
        if m.parent_id and re.search(
            r"第.{1,3}[张幅]|这张|那张|图中|照片|选了|买了|最后选|决定买|就是它|这是|这个是|(?:image|photo) *[1-9]",
            m.text,
            re.I,
        ):
            return "followup"
        return None

    def _add(self, m):
        if not (m.ordinary and m.listable and not m.archived and not m.proactive):
            return
        if m.role not in {"user", "assistant", "tool"}:
            return
        if m.role == "tool":
            from dataclasses import replace

            m = replace(m, text="", reply="", attachments=())
        body = _encode_message(m)
        existing = self.db.execute("SELECT body FROM messages WHERE id=?", (m.id,)).fetchone()
        if existing:
            if not self.source and existing[0] != body:
                raise ValueError("Use a new message ID for edits")
            return
        kind = self._kind(m)
        # External sources keep the original transcript. The local fallback only
        # needs messages carrying media, parent edges, decisions and replies.
        self.db.execute(
            "INSERT INTO messages(id,body) VALUES (?,?)",
            (m.id, body if self.source is None else ""),
        )
        if kind:
            self.db.execute(
                "INSERT OR IGNORE INTO jobs(id,kind,deadline) VALUES(?,?,?)",
                (m.id, kind, time.time() + 3600),
            )

    async def record(self, message):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            self._add(message)

    async def sync(self):
        # Optional event log, returning (next_cursor, ordered_messages).
        if not hasattr(self.source, "scan"):
            return 0
        row = self.db.execute("SELECT value FROM settings WHERE key='cursor'").fetchone()
        cursor = row[0] if row else None
        next_cursor, batch = await self.source.scan(cursor, 100)
        if not isinstance(next_cursor, str) or len(batch) > 100:
            raise ValueError("Invalid source page")
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            for message in batch:
                self._add(message)
            self.db.execute("INSERT OR REPLACE INTO settings VALUES('cursor',?)", (next_cursor,))
        return len(batch)

    async def set_active(self, message_ids, active):
        ids = list(dict.fromkeys(message_ids))
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            self.db.executemany(
                "UPDATE messages SET active=? WHERE id=?", [(int(active), i) for i in ids]
            )
        for i in range(0, len(ids), 400):
            self.core.retire(ids[i : i + 400], not active)
        if active:
            for mid in ids:
                message = await self.get_message(mid)
                if message and (kind := self._kind(message)):
                    self.db.execute(
                        "INSERT OR IGNORE INTO jobs(id,kind,deadline) VALUES(?,?,?)",
                        (mid, kind, time.time() + 3600),
                    )
        else:
            self.db.executemany("DELETE FROM jobs WHERE id=?", [(mid,) for mid in ids])

    async def set_leaf(self, leaf_id):
        if self.source:
            raise ValueError("Set the current branch through your host")
        leaf = await self.get_message(leaf_id)
        if not leaf:
            raise KeyError(leaf_id)
        pair = leaf.conversation_id, leaf.channel_id
        chain = set()
        item = leaf
        while item:
            if item.id in chain or (item.conversation_id, item.channel_id) != pair:
                raise ValueError("Invalid parent chain")
            chain.add(item.id)
            if not item.parent_id:
                break
            item = await self.get_message(item.parent_id)
            if item is None:
                raise ValueError("Missing parent")
        remove = []
        restore = []
        for r in self.db.execute("SELECT body,active FROM messages ORDER BY rowid"):
            m = _decode(r[0])
            if (m.conversation_id, m.channel_id) != pair:
                continue
            if r[1] and m.id not in chain:
                remove.append(m.id)
            if not r[1] and m.id in chain:
                restore.append(m.id)
        await self.set_active(remove, False)
        await self.set_active(restore, True)

    async def drain(self, limit=12):
        async with self._drain_lock:
            rows = self.db.execute(
                "SELECT * FROM jobs WHERE due<=? ORDER BY rowid LIMIT ?",
                (time.time(), max(0, limit)),
            ).fetchall()
            completed = 0
            for row in rows:
                mid = row["id"]
                try:
                    async with asyncio.timeout(20):
                        msg = await self.get_message(mid)
                        result = (
                            await self._process(msg, row["kind"])
                            if msg and msg.eligible and msg.id == mid
                            else "stale"
                        )
                    if result == "pending" and time.time() < row["deadline"]:
                        self.db.execute("UPDATE jobs SET due=? WHERE id=?", (time.time() + 10, mid))
                        continue
                    self.db.execute("DELETE FROM jobs WHERE id=?", (mid,))
                    self._count("sent" if result == "sent" else "stale")
                    completed += 1
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    n = row["attempts"] + 1
                    if n >= 8:
                        self.db.execute("DELETE FROM jobs WHERE id=?", (mid,))
                        self._count("failed")
                    else:
                        self.db.execute(
                            "UPDATE jobs SET attempts=?,due=?,error=? WHERE id=?",
                            (n, time.time() + min(3600, 5 * 2 ** (n - 1)), type(exc).__name__, mid),
                        )
            return completed

    async def _process(self, msg: Message, kind: str) -> str:
        if not await self.is_active(msg.id):
            return "stale"
        if kind == "followup":
            parent = await self._image_parent(msg)
            if parent is None or not await self.is_active(parent.id):
                return "stale"
            pending = self.db.execute("SELECT 1 FROM jobs WHERE id=?", (parent.id,)).fetchone()
            if pending:
                return "pending"
            result = self.core.followup(
                {
                    "message_id": msg.id,
                    "conversation_id": msg.conversation_id,
                    "created_at": msg.created_at,
                    "text": msg.text[:1600],
                    "parent_image_message_id": parent.id,
                }
            )
            return "sent" if result and result.get("linked") else "stale"
        images = []
        pin = []
        has_image = False
        for ordinal, aid in enumerate(msg.attachments):
            media = await self.media.get(aid)
            if not media or media.get("kind") != "image":
                continue
            has_image = True
            if (
                self.new_only
                and datetime.fromisoformat(media["created_at"]).timestamp() < self.started
            ):
                continue
            encoded = await self.encode(media, ordinal)
            images.append(encoded)
            pin.append(aid)
        if not images:
            if msg.parent_id and not has_image:
                return await self._process(msg, "followup")
            return "stale"
        if len(images) > 9:
            raise ValueError("Maximum 9 images per message")
        # Recheck branch immediately before commit; cancellation/retirement cannot reuse stale work.
        if not await self.is_active(msg.id):
            return "stale"
        result = await self.core.commit(
            {
                "op": "commit",
                "message_id": msg.id,
                "conversation_id": msg.conversation_id,
                "channel_id": msg.channel_id,
                "created_at": msg.created_at,
                "text": msg.text[:4000],
                "images": images,
            }
        )
        if result and result.get("ok"):
            if not await self.is_active(msg.id):
                self.core.retire([msg.id], True)
                return "stale"
            await self.media.pin(pin)
            return "sent"
        raise RuntimeError("memory commit unacknowledged")

    async def _image_parent(self, msg: Message) -> Message | None:
        parent_id = msg.parent_id
        for _ in range(12):
            if not parent_id:
                return None
            parent = await self.get_message(parent_id)
            if (
                not parent
                or parent.channel_id != msg.channel_id
                or parent.conversation_id != msg.conversation_id
                or not await self.is_active(parent_id)
            ):
                return None
            if parent.role != "user":
                parent_id = parent.parent_id
                continue
            if not parent.eligible:
                return None
            for aid in parent.attachments:
                item = await self.media.get(aid)
                if item and item.get("kind") == "image":
                    return parent
            parent_id = parent.parent_id
        return None

    def _count(self, key: str) -> None:
        self.db.execute(
            "INSERT INTO stats VALUES(?,1) ON CONFLICT(key) DO UPDATE SET value=value+1", (key,)
        )

    async def status(self) -> dict:
        return {
            "oldest_due": self.db.execute("SELECT min(due) FROM jobs").fetchone()[0],
            "queue": self.db.execute("SELECT count(*) FROM jobs").fetchone()[0],
            **{
                k: self.db.execute("SELECT value FROM stats WHERE key=?", (k,)).fetchone()[0]
                if self.db.execute("SELECT value FROM stats WHERE key=?", (k,)).fetchone()
                else 0
                for k in ("failed", "sent", "stale")
            },
            "retries": self.db.execute("SELECT coalesce(sum(attempts),0) FROM jobs").fetchone()[0],
        }

    async def start(self) -> None:
        if self._task is None:
            self._closed = False
            self._task = asyncio.create_task(self._run())

    async def _run(self) -> None:
        while not self._closed:
            for action in (self.sync, self.drain):
                try:
                    if action == self.sync:
                        async with asyncio.timeout(5):
                            await action()
                    else:
                        await action()
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    logging.getLogger(__name__).warning("Sync failed: %s", type(exc).__name__)
            await asyncio.sleep(5)

    async def close(self) -> None:
        self._closed = True
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        self.db.close()


def _encode_message(m: Message) -> str:
    return json.dumps(
        {
            k: getattr(m, k)
            for k in (
                "id",
                "conversation_id",
                "channel_id",
                "created_at",
                "text",
                "attachments",
                "parent_id",
                "role",
                "ordinary",
                "proactive",
                "archived",
                "listable",
                "reply",
            )
        },
        ensure_ascii=False,
    )


def _decode(raw: str) -> Message:
    value = json.loads(raw)
    value["attachments"] = tuple(value["attachments"])
    return Message(**value)
