"""Per-upload preparation, per-send claims and a single bounded join."""

from __future__ import annotations

import asyncio
import hashlib
import re
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from . import face_backend

MAX_PENDING = 9
CACHE_TTL = 60.0
TICKET_TTL = 45.0
FRESH_UPLOAD_S = 0.150
TURN_WAIT_S = 0.080
DEADLINE_MARGIN_S = 0.010
CACHE_MAX = 64
_DECLINE = re.compile(
    r"(?:不需要|不用|别|不要|不许|禁止|无需).{0,16}(?:认人|识别|人脸|认脸|分析|照片|图片|看图|看我|参考图)|(?:don.t|do not|no).{0,16}(?:recogni|identif|face|photo)",
    re.I,
)


@dataclass
class _Broker:
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    jobs: dict = field(default_factory=dict)
    cache: OrderedDict = field(default_factory=OrderedDict)
    worker: asyncio.Task | None = None
    epoch: int = 0


def _broker(storage):
    if not hasattr(storage, "_broker"):
        storage._broker = _Broker()
    return storage._broker


def _fresh(record):
    try:
        at = datetime.fromisoformat(record["created_at"].replace("Z", "+00:00"))
        if at.tzinfo is None:
            at = at.replace(tzinfo=timezone.utc)
        return time.time() - at.timestamp() <= FRESH_UPLOAD_S
    except (KeyError, ValueError, AttributeError, TypeError, OverflowError):
        return True  # Missing timestamps cannot justify delaying a bare photo.


def _digest(record):
    path = Path(record["storage_path"])
    if not 0 < path.stat().st_size <= 8 * 1024 * 1024:
        return None
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _active(storage, version):
    return face_backend.enabled(storage) and face_backend.generation(storage) == version


def _cached(b, storage, version, record, digest, *, claimed=False):
    if not digest:
        return None
    for key in ((storage, version, digest, None), (storage, version, digest, record["id"])):
        if claimed and key[-1] is not None:
            continue
        result = b.cache.get(key)
        if result:
            if result[1] > time.monotonic():
                return result[0]
            b.cache.pop(key, None)
    return None


def _store(b, key, value, ttl):
    b.cache[key] = (value, time.monotonic() + ttl)
    b.cache.move_to_end(key)
    while len(b.cache) > CACHE_MAX:
        b.cache.popitem(last=False)

    # No activity is required to release expired unsent work.
    def expire():
        item = b.cache.get(key)
        if item and item[1] <= time.monotonic():
            b.cache.pop(key, None)

    asyncio.get_running_loop().call_later(ttl + 0.02, expire)


async def _prepare(b, storage, version, record, prewarm):
    try:
        async with asyncio.timeout(2.0):
            digest = await asyncio.to_thread(_digest, record)
            if not digest or record.get("sha256", digest) != digest:
                return None
            async with b.lock:
                if not _active(storage, version):
                    return None
                item = _cached(b, storage, version, record, digest)
                if item:
                    return item
                # Different upload IDs with identical bytes may share active work.
                for (owner, rev, sha, _), (entry, expiry) in reversed(b.cache.items()):
                    if (
                        owner is storage
                        and rev == version
                        and sha == digest
                        and expiry > time.monotonic()
                    ):
                        return entry
                result = await face_backend.classify(storage, {**record, "sha256": digest})
                if not result or result.get("sha256") != digest or not _active(storage, version):
                    return None
                box = result.get("box")
                if box is not None and (
                    not isinstance(box, list)
                    or len(box) != 2
                    or not all(type(v) is int and 0 <= v <= 1000 for v in box)
                ):
                    return None
                value = (time.monotonic(), digest, box)
                _store(b, (storage, version, digest, record["id"]), value, TICKET_TTL)
                return value
    except Exception:
        return None


def _job(b, storage, version, record, prewarm):
    k = (storage, version, record["id"], record["storage_path"])
    job = b.jobs.get(k)
    if job and not job.cancelled():
        return job
    if len(b.jobs) >= MAX_PENDING:
        return None
    job = asyncio.create_task(_prepare(b, storage, version, record, prewarm))
    b.jobs[k] = job

    def forget(task):
        if b.jobs.get(k) is task:
            b.jobs.pop(k, None)

    job.add_done_callback(forget)
    return job


def schedule(storage, record):
    if face_backend.enabled(storage) and record.get("kind") == "image":
        _job(_broker(storage), storage, face_backend.generation(storage), record, True)


@dataclass
class _Ticket:
    storage: object
    version: int
    epoch: int
    ready_only: bool
    created: float = field(default_factory=time.monotonic)
    items: list = field(default_factory=list)
    closed: bool = False


async def _verify(b, storage, v, r, task):
    try:
        digest = await asyncio.to_thread(_digest, r)
        if not digest or r.get("sha256", digest) != digest:
            return None
        if task is None:
            val = _cached(b, storage, v, r, digest, claimed=True)
        else:
            val = await asyncio.shield(task)
        if val and val[1] == digest:
            return time.monotonic(), digest, val[2]
    except Exception:
        return None


def begin(storage, records, text, *, rewrite=False):
    if not records or not face_backend.enabled(storage) or _DECLINE.search(text or ""):
        return None
    images = [
        r for r in records if r.get("kind") == "image" and r.get("storage_path") and r.get("id")
    ][:MAX_PENDING]
    if not images:
        return None
    b = _broker(storage)
    v = face_backend.generation(storage)
    t = _Ticket(
        storage,
        v,
        b.epoch,
        bool(rewrite or (not (text or "").strip() and any(_fresh(r) for r in images))),
    )
    for ordinal, r in enumerate(images, 1):
        digest = r.get("sha256")
        hit = _cached(b, storage, v, r, digest, claimed=rewrite)
        if hit and digest:
            done = asyncio.get_running_loop().create_future()
            done.set_result(hit)
            t.items.append((ordinal, r, done, None))
            continue
        if rewrite and digest:
            continue
        task = None if rewrite else _job(b, storage, v, r, False)
        if task is None and not rewrite:
            continue
        check = asyncio.create_task(_verify(b, storage, v, r, task))
        t.items.append((ordinal, r, check, task))
    return t if t.items else None


def _discard(b, t):
    for _, record, check, job in t.items:
        if not check.done():
            check.cancel()
        if job is not None and not job.done():
            job.cancel()
        for k in list(b.cache):
            if k[0] is t.storage and k[1] == t.version and k[3] == record["id"]:
                b.cache.pop(k, None)


def cancel(ticket):
    if ticket is not None and not ticket.closed:
        ticket.closed = True
        _discard(_broker(ticket.storage), ticket)


def invalidate(storage):
    b = _broker(storage)
    b.epoch += 1
    for key in list(b.cache):
        if key[0] is storage:
            b.cache.pop(key, None)
    for key, job in list(b.jobs.items()):
        if key[0] is storage:
            job.cancel()
            b.jobs.pop(key, None)


async def finish(ticket, shared_deadline):
    if ticket is None or ticket.closed:
        return []
    b = _broker(ticket.storage)
    t = ticket
    start = time.monotonic()
    end = (
        start
        if t.ready_only
        else max(start, min(shared_deadline, start + TURN_WAIT_S) - DEADLINE_MARGIN_S)
    )
    try:
        if (
            t.epoch != b.epoch
            or not _active(t.storage, t.version)
            or start - t.created > TICKET_TTL
        ):
            return []
        pending = [f for _, _, f, _ in t.items if not f.done()]
        if pending and end > start:
            await asyncio.wait(pending, timeout=max(0, end - time.monotonic()))
        if t.epoch != b.epoch or not _active(t.storage, t.version) or t.closed:
            return []
        blocks = []
        for i, r, f, _ in t.items:
            if not f.done() or f.cancelled():
                continue
            val = f.result()
            if not val or val[0] > end:
                continue
            _, digest, box = val
            _store(b, (t.storage, t.version, digest, None), val, CACHE_TTL)
            if box is not None:
                x, y = (round(n / 10) for n in box)
                blocks.append(
                    {
                        "type": "text",
                        "text": f"本轮第 {i} 张图中，从左 {x}%、从上 {y}% 处的那张脸与{t.storage.face_name}的参考照相似。",
                    }
                )
        return blocks
    finally:
        cancel(t)
