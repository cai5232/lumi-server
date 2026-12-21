"""Private stdio adapter for upstream Visual-Memory_DLC. No credentials in Python.
One process, event loop and state root per Lumi account. Stdout is JSON RPC only.
"""
import asyncio
import contextvars
import uuid
from datetime import datetime, timezone
import base64
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "vendor" / "visual-memory"))
from visual_memory import Plugin, Message
from visual_memory.core import PHOTO
from visual_memory.media import encode

pending = {}
sequence = 0
vm = None
turns = {}
cache_only = contextvars.ContextVar("cache_only", default=False)
probe_message = contextvars.ContextVar("probe_message", default=None)


def emit(value):
    print(json.dumps(value, ensure_ascii=False), flush=True)


async def host(method, params):
    global sequence
    sequence += 1
    key = str(sequence)
    future = asyncio.get_running_loop().create_future()
    pending[key] = future
    emit({"callback": key, "method": method, "params": params})
    try:
        return await asyncio.wait_for(future, 40)
    finally:
        pending.pop(key, None)


class Vision:
    model_id = os.environ["LUMI_VISUAL_SPACE"]

    async def embed_image(self, data, mime):
        return await host("vision", {"kind": "image_embedding", "data": base64.b64encode(data).decode(), "mime": mime, "cacheOnly": cache_only.get()})

    async def embed_text(self, text):
        return await host("vision", {"kind": "text_embedding", "text": text, "cacheOnly": cache_only.get()})

    async def caption(self, data, mime):
        return await host("vision", {"kind": "caption", "data": base64.b64encode(data).decode(), "mime": mime, "cacheOnly": cache_only.get()})


class Source:
    async def get_message(self, key):
        probe = probe_message.get()
        if probe and probe.id == key: return probe
        row = await host("source", {"id": key})
        return Message(**row["message"]) if row and row.get("message") else None

    async def direct_reply(self, key):
        row = await host("reply", {"id": key})
        return Message(**row["message"]) if row and row.get("active") and row.get("message") else None

    async def is_active(self, key):
        probe = probe_message.get()
        if probe and probe.id == key: return True
        row = await host("source", {"id": key})
        return bool(row and row.get("active"))


async def repair_cached(ids):
    """Repair only already-admitted IDs, using cached vectors/descriptions only.

    Hold the journal drain lock so background retries cannot race this repair.
    Preflight all vectors before committing any event; missing caches remain pending
    for an explicit decision rather than silently starting paid analysis.
    """
    repaired, cached_missing, skipped = [], [], []
    token = cache_only.set(True)
    try:
        async with vm.journal._drain_lock:
            for mid in ids:
                if not vm.journal.db.execute("SELECT 1 FROM messages WHERE id=?", (mid,)).fetchone():
                    skipped.append(mid); continue
                message = await vm.journal.get_message(mid)
                if not message or not message.eligible or not await vm.journal.is_active(mid):
                    skipped.append(mid); continue
                kind = vm.journal._kind(message)
                if not kind:
                    skipped.append(mid); continue
                if kind == "image":
                    media = await asyncio.gather(*(vm.media.get(aid) for aid in message.attachments))
                    if any(not r or r.get("kind") != "image" for r in media):
                        skipped.append(mid); continue
                    encoded = await asyncio.gather(*(encode(r, i) for i, r in enumerate(media)))
                    vectors = await asyncio.gather(*(vm.core._vector(im) for im in encoded))
                    if any(vector is None for vector in vectors):
                        cached_missing.append(mid); continue
                try:
                    result = await vm.journal._process(message, kind)
                    if result == "sent":
                        vm.journal.db.execute("DELETE FROM jobs WHERE id=?", (mid,))
                        repaired.append(mid)
                    else: skipped.append(mid)
                except Exception:
                    cached_missing.append(mid)
    finally:
        cache_only.reset(token)
    return {"repaired": repaired, "cacheMissing": cached_missing, "skipped": skipped, "paidRequestsAllowed": False}


def expire_turn(token):
    turn = turns.pop(token, None)
    if turn: turn.cancel()


async def dispatch(row):
    try:
        method, p = row["method"], row.get("params") or {}
        if method == "status":
            result = await vm.status()
        elif method == "upload":
            result = {"id": await vm.upload(base64.b64decode(p["data"], validate=True), p.get("name", "image.jpg"), prewarm=False)}
        elif method == "record":
            await vm.record(Message(**p["message"])); result = {"ok": True}
        elif method == "begin":
            if len(turns) >= 64: expire_turn(next(iter(turns)))
            turn = await vm.begin(Message(**p["message"]), exclude_ids=p.get("exclude_ids", ()), planner={"appearance_subjects": []})
            token = uuid.uuid4().hex
            turns[token] = turn
            asyncio.get_running_loop().call_later(120, expire_turn, token)
            result = {"token": token}
        elif method == "finish":
            turn = turns.pop(p.get("token"), None)
            if not turn: raise ValueError("Unknown visual turn")
            try:
                # Explicit old-photo questions may need one text-query embedding.
                # It runs concurrently with ordinary host preparation; do not
                # spend the 600ms validation allowance waiting for network work.
                if turn.lookup and (turn.detail or turn.compare or turn.indexed or PHOTO.search(turn.message.text)):
                    try:
                        await asyncio.wait_for(asyncio.shield(turn.lookup), timeout=3.5)
                    except Exception: pass
                result = {"parts": await turn.finish(wire="mcp", seen=p.get("seen", ()), spent=p.get("spent", 0))}
            finally:
                turn.cancel()
        elif method == "repair_cached":
            result = await repair_cached(p.get("ids", []))
        elif method == "verify_cached":
            # An ephemeral source scoped to this diagnostic task only. Never
            # recorded in the chat, photo journal, or long-term memory.
            current = Message(id="vm-probe-"+uuid.uuid4().hex,
                              conversation_id=p.get("threadId", "default"), channel_id="main",
                              created_at=datetime.now(timezone.utc).isoformat(), text=str(p.get("query", ""))[:1000])
            cache_token = cache_only.set(True)
            probe_token = probe_message.set(current)
            turn = None
            try:
                turn = await vm.begin(current, record=False, planner={"appearance_subjects": []})
                if turn.lookup:
                    try: await asyncio.wait_for(asyncio.shield(turn.lookup), timeout=3.5)
                    except Exception: pass
                result = {"parts": await turn.finish(wire="mcp")}
            finally:
                if turn: turn.cancel()
                probe_message.reset(probe_token)
                cache_only.reset(cache_token)
        elif method == "context":
            turn = await vm.begin(Message(**p["message"]), exclude_ids=p.get("exclude_ids", ()), planner={"appearance_subjects": []})
            try:
                result = {"parts": await turn.finish(wire="mcp", seen=p.get("seen", ()), spent=p.get("spent", 0))}
            finally:
                turn.cancel()
        elif method == "recall":
            result = {"parts": await vm.recall_image(p["arguments"], current=Message(**p["message"]), wire="mcp")}
        elif method == "album_get":
            result = await vm.album.get()
        elif method == "album_save":
            result = await vm.album.save(p)
        elif method == "media":
            from visual_memory.media import read
            item = await vm.media.get(p["id"])
            if not item: raise ValueError("Unknown image")
            data, mime = await asyncio.to_thread(read, item, bool(p.get("preview", True)))
            result = {"data": base64.b64encode(data).decode(), "mime": mime}
        elif method in ("retire", "restore"):
            await getattr(vm, method)(p["ids"]); result = {"ok": True}
        elif method == "drain":
            result = await vm.drain()
        else:
            raise ValueError("Unknown visual memory operation")
        emit({"id": row["id"], "result": result})
    except Exception as exc:
        # Never serialize provider exceptions (may contain auth or image payloads).
        emit({"id": row.get("id"), "error": type(exc).__name__})


async def main():
    global vm
    os.umask(0o077)
    vm = Plugin(os.environ["LUMI_VISUAL_ROOT"], Vision(), source=Source(), new_only=False,
                auto_inject=os.environ.get("LUMI_VISUAL_AUTO", "1") == "1", grace=.6, zone="Asia/Shanghai")
    # Host admits only new sends after enablement; no historical scan is exposed.
    await vm.start()
    reader = asyncio.StreamReader(limit=32 * 1024 * 1024)
    await asyncio.get_running_loop().connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin)
    tasks = set()
    emit({"ready": True})
    try:
        while raw := await reader.readline():
            row = json.loads(raw)
            if "callback" in row:
                future = pending.get(str(row["callback"]))
                if future and not future.done():
                    if row.get("error"): future.set_exception(RuntimeError("Host operation failed"))
                    else: future.set_result(row.get("result"))
            else:
                task = asyncio.create_task(dispatch(row)); tasks.add(task); task.add_done_callback(tasks.discard)
    finally:
        for task in tasks: task.cancel()
        await vm.close()


if __name__ == "__main__":
    asyncio.run(main())
