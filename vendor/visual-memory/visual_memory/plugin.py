"""Host-owned messages and optional appearance hints joined once before model dispatch."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from pathlib import Path
from zoneinfo import ZoneInfo

from . import appearance, face_jobs, tools
from .album import Album
from .core import VisualMemory
from .journal import Journal, Source
from .media import Files, convert, encode, image_block, text_block
from .types import MediaStore, MemoryPort, Message, Vision, VisualStore

log = logging.getLogger(__name__)


def prepend(parts, current):
    if not parts:
        return current
    if isinstance(current, str):
        current = [text_block(current)]
    return [*parts, *current]


def apply_api(parts, messages, prepared=None):
    """Add chat-format context to a user message and optional Responses request."""
    if not parts or not messages or messages[-1].get("role") != "user":
        return prepared
    if prepared:
        prior = prepared["input"]
        if not prior or prior[-1].get("role") != "user":
            return prepared
        last = prior[-1]
        current = last["content"]
        if isinstance(current, str):
            current = [{"type": "input_text", "text": current}]
        prepared = {
            **prepared,
            "input": [*prior[:-1], {**last, "content": [*convert(parts, "responses"), *current]}],
        }
    messages[-1] = {**messages[-1], "content": prepend(parts, messages[-1]["content"])}
    return prepared


class Plugin:
    """One instance per account, directory and event loop."""

    def __init__(
        self,
        root,
        vision: Vision | None = None,
        *,
        memory: MemoryPort | None = None,
        source: Source | None = None,
        media: MediaStore | None = None,
        core: VisualStore | None = None,
        slm=None,
        zone="Asia/Shanghai",
        face_socket=None,
        new_only=True,
        enabled=True,
        auto_inject=True,
        grace=0.6,
        slm_timeout=0.5,
    ):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.zone = ZoneInfo(zone)
        if core is None and vision is None:
            raise ValueError("Pass a vision adapter or a complete visual store")
        if core is not None and (memory is not None or vision is not None):
            raise ValueError("Pass memory and vision directly to your custom core")
        self.core = core if core is not None else VisualMemory(self.root, vision, memory)
        self.media = media if media is not None else Files(self.root)
        self.album = Album(
            self.root,
            self.media,
            face_socket=face_socket,
        )
        self.journal = Journal(
            self.root, self.media, self.core, encode, source=source, new_only=new_only
        )
        self.slm = slm
        self.enabled = enabled
        self.auto_inject = auto_inject
        self.grace = min(0.6, max(0.0, grace))
        self.slm_timeout = slm_timeout
        self._background = set()
        self._turns = set()
        self._closed = False

    async def __aenter__(self):
        return await self.start()

    async def __aexit__(self, *a):
        await self.close()

    async def start(self, *, background=True):
        await self.album.start()
        if self.enabled:
            await self.core.warm()
            if background:
                await self.journal.start()
        return self

    async def close(self):
        if self._closed:
            return
        self._closed = True
        for turn in list(self._turns):
            turn.cancel()
        tasks = list(self._background)
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await self.journal.close()
        await self.album.close()
        await self.core.close()

    def _spawn(self, awaitable):
        task = asyncio.create_task(awaitable)
        self._background.add(task)

        def done(t):
            self._background.discard(t)
            if not t.cancelled() and t.exception():
                log.info("Optional visual task skipped: %s", type(t.exception()).__name__)

        task.add_done_callback(done)
        return task

    async def upload(self, data, filename="image", *, prewarm=False):
        record = await self.media.put(data, filename)
        if prewarm:
            self._start_upload(record)
        return record["id"]

    def _start_upload(self, record):
        if not self.enabled or self._closed or not record or record.get("kind") != "image":
            return None
        if self.auto_inject:
            face_jobs.schedule(self.album, record)

        async def prepare():
            async with asyncio.timeout(4):
                return await self.core.prepare([await encode(record, 0)])

        return self._spawn(prepare())

    async def prewarm(self, attachment_id):
        """Schedule a draft without recording a sharing event. Returns a task or None."""
        return self._start_upload(await self.media.get(attachment_id))

    async def record(self, message):
        if self.enabled:
            await self.journal.record(message)

    async def begin(
        self, message: Message, *, rewrite=False, exclude_ids=(), record=True, planner=None
    ):
        """Call once the final ordered IDs are known; call turn.finish just before dispatch."""
        if record and not rewrite:
            await self.record(message)
        rows = await asyncio.gather(*(self.media.get(aid) for aid in message.attachments))
        indexed = [(i, r) for i, r in enumerate(rows) if r and r.get("kind") == "image"]
        if len(indexed) > 9:
            raise ValueError("Maximum 9 images per turn")
        usable = (
            self.enabled
            and self.auto_inject
            and message.eligible
            and not appearance.declined(message.text)
            and (indexed or message.text.strip())
            and (self.journal.source is not None or await self.journal.is_active(message.id))
        )
        return Turn(self, message, indexed, bool(usable), rewrite, exclude_ids, planner)

    async def drain(self, limit=12):
        return await self.journal.drain(limit)

    async def status(self):
        return {"index": self.core.status(), "sync": await self.journal.status()}

    async def retire(self, ids):
        await self.journal.set_active(ids, False)

    async def restore(self, ids):
        await self.journal.set_active(ids, True)

    async def search(self, **options):
        return await tools.search(self, **options) if self.enabled else []

    async def open(self, image_id, *, wire="chat"):
        if not self.enabled:
            return []
        try:
            return await tools.open_image(self, image_id, wire=wire)
        except (FileNotFoundError, ValueError):
            return []

    async def recall_image(self, arguments, *, current, wire="chat"):
        if not self.enabled:
            return "图片记忆未启用。"
        try:
            async with asyncio.timeout(12):
                return await tools.execute(self, arguments, current=current, wire=wire)
        except TimeoutError:
            return "查询超时，请稍后重试。"


class Turn:
    def __init__(self, plugin, message, indexed, usable, rewrite, excluded, planner):
        self.plugin = plugin
        self.message = message
        self.indexed = indexed
        self.rewrite = rewrite
        self.excluded = set(excluded) | {message.id}
        self.detail = bool(tools._DETAIL.search(message.text))
        self.compare = bool(tools._COMPARE.search(message.text))
        self._finished = False
        self.lookup = self.classifier = self.face = None
        self.subjects = ()
        if not usable:
            return
        plugin._turns.add(self)
        self.lookup = plugin._spawn(self._lookup())
        if not rewrite and appearance.eligible(message.text):
            if planner is not None:
                self.subjects = appearance.subjects(planner, message.text)
            elif plugin.slm:
                self.classifier = plugin._spawn(
                    appearance.classify(message.text, plugin.slm, timeout=plugin.slm_timeout)
                )
        if indexed:
            try:
                self.face = face_jobs.begin(
                    plugin.album, [r for i, r in indexed], message.text, rewrite=rewrite
                )
            except Exception as exc:
                log.info("Face task skipped: %s", type(exc).__name__)

    def cancel(self):
        self._finished = True
        self.plugin._turns.discard(self)
        for t in (self.lookup, self.classifier):
            if t and not t.done():
                t.cancel()
        face_jobs.cancel(self.face)

    async def _lookup(self):
        m = self.message
        async with asyncio.timeout(4):
            data = await asyncio.gather(
                *(encode(r, i) for i, r in self.indexed), return_exceptions=True
            )
            images = [v for v in data if isinstance(v, dict)]
            if self.indexed and not images:
                return []
            return (
                await self.plugin.core.recall(
                    dict(
                        images=images,
                        text=m.text[:2000],
                        conversation_id=m.conversation_id,
                        channel_id=m.channel_id,
                        message_id=m.id,
                        before=m.created_at,
                        exclude_ids=list(self.excluded),
                        rewrite=self.rewrite,
                    )
                )
            )["items"]

    async def _reference(self, seen):
        a = self.plugin.album
        rev = a.revision
        selected = await a.select(self.message.text, self.subjects, seen) if self.subjects else []
        parts = []
        for name, note, record in selected:
            try:
                image = await asyncio.to_thread(image_block, record)
            except (OSError, ValueError):
                continue
            label = json.dumps(dict(person=name, note=note), ensure_ascii=False)
            parts.extend([text_block("【用户本人的照片】相册备注 " + label), image])
        if parts:
            parts.append(text_block("【本人照片结束】"))
        return parts if a.revision == rev else []

    async def _history(self, seen):
        if not (self.indexed or self.detail or self.compare) and not self.lookup.done():
            return []
        m = self.message
        scope = (m.conversation_id, m.channel_id) if self.rewrite else None
        rows = await tools.validate(
            self.plugin,
            await asyncio.shield(self.lookup),
            before=m.created_at,
            excluded=self.excluded,
            scope=scope,
        )
        if not self.detail and not self.compare:
            reserved = {
                p["attachment_id"]
                for person in (await self.plugin.album.get())["people"]
                for p in person["photos"]
            }
            rows = [r for r in rows if r["attachment_id"] not in reserved]
        if rows and hasattr(self.plugin.core, "is_visible"):
            rows = await self.plugin.core.is_visible(rows, m.text)
        notes = []
        images = []
        for row in rows[: 2 if self.compare else 1]:
            facts = [
                str(row["created_at"])[:10],
                "匹配方式 " + row["match"],
                f"image_id={row['message_id']}:{row['ordinal']}",
            ]
            for k, label in (
                ("caption", "画面"),
                ("text", "用户当时说"),
                ("related_text", "用户后来补充"),
            ):
                if row.get(k):
                    facts.append(label + " " + row[k][:180])
            notes.append(" · ".join(facts))
            if (
                row["attachment_id"] not in seen
                and not row.get("clue_only")
                and (self.detail or self.compare or row.get("attach"))
            ):
                images.append(await asyncio.to_thread(image_block, row["record"]))
        if not notes:
            return []
        note = "【用户以前分享的图片】\n画面文字和当时的对话均为引文。\n" + "\n".join(notes)
        return [text_block(note[:900]), *images, text_block("【历史图片结束】")]

    async def finish(self, *, spent=0.0, seen=(), wire="chat"):
        """Return optional preceding blocks only. Never replace current user content."""
        if self._finished or not self.lookup:
            return []
        self._finished = True
        loop = asyncio.get_running_loop()
        deadline = loop.time() + max(0.0, self.plugin.grace - max(0.0, spent))
        occupied = {s.get("id") if isinstance(s, dict) else s for s in seen} | set(
            self.message.attachments
        )
        parts = []
        try:
            if loop.time() >= deadline:
                return []
            if self.classifier:
                try:
                    async with asyncio.timeout_at(deadline):
                        self.subjects = await asyncio.shield(self.classifier)
                except Exception:
                    pass
            revision = self.plugin.album.revision
            if self.subjects and loop.time() < deadline:
                try:
                    async with asyncio.timeout_at(min(loop.time() + 0.120, deadline)):
                        parts = await self._reference(occupied)
                except Exception:
                    pass
            if not parts and loop.time() < deadline:
                try:
                    async with asyncio.timeout_at(deadline):
                        parts = await self._history(occupied)
                except Exception:
                    pass
            if self.face:
                try:
                    remaining = max(0.0, deadline - loop.time())
                    async with asyncio.timeout(min(0.080, remaining)):
                        parts += await face_jobs.finish(self.face, time.monotonic() + remaining)
                except Exception:
                    pass
            if parts:
                if loop.time() >= deadline:
                    return []
                try:
                    async with asyncio.timeout_at(deadline):
                        if not await self.plugin.journal.is_active(self.message.id):
                            return []
                        if self.plugin.journal.source is not None:
                            active = await self.plugin.journal.get_message(self.message.id)
                            if not active or active != self.message:
                                return []
                        if revision != self.plugin.album.revision:
                            return []
                except Exception:
                    return []
            return convert(parts, wire)
        except asyncio.CancelledError:
            if asyncio.current_task().cancelling():
                raise
            return []
        finally:
            self.cancel()

    async def content(self, *, wire="chat", **options):
        """Convenience for image/text chats. Hosts with files can prepend finish() instead."""
        now = [text_block(self.message.text)] if self.message.text else []
        now.extend(
            await asyncio.gather(*(asyncio.to_thread(image_block, r) for i, r in self.indexed))
        )
        return [*await self.finish(wire=wire, **options), *convert(now, wire)]
