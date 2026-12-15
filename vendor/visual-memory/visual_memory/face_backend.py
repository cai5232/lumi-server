"""Transport for manually selected user reference photos. No persistent templates."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import struct

log = logging.getLogger(__name__)
MAX_BYTES = 8 * 1024 * 1024


def generation(storage):
    return getattr(storage, "_face_generation", 0)


def enabled(storage):
    return bool(getattr(storage, "_face_ids", ()))


def invalidate(storage):
    storage._face_ids = ()
    storage._face_generation = generation(storage) + 1
    job = getattr(storage, "_face_prime", None)
    if job is not None and not job.done():
        job.cancel()
    from . import face_jobs

    face_jobs.invalidate(storage)


def activate(storage, ids):
    if not storage.face_socket:
        return
    storage._face_ids = tuple(ids)
    storage._face_prime = asyncio.create_task(_refresh_worker(storage, generation(storage), ids))


async def _frames(storage, ids, query=None):
    from .media import read

    records = [await storage.media.get(aid) for aid in ids]
    if query:
        records.append(query)
    if not all(r and r.get("kind") == "image" for r in records):
        raise ValueError("Missing photo")

    def load():
        frames = [read(r)[0] for r in records]
        if not all(0 < len(b) <= MAX_BYTES for b in frames):
            raise ValueError("Invalid photo")
        return frames

    return await asyncio.to_thread(load)


async def _send(storage, op, frames):
    reader, writer = await asyncio.open_unix_connection(storage.face_socket, limit=1024)
    try:
        header = json.dumps(
            {"op": op, "sizes": [len(f) for f in frames]}, separators=(",", ":")
        ).encode()
        writer.write(struct.pack("!I", len(header)) + header)
        for f in frames:
            for i in range(0, len(f), 65536):
                writer.write(memoryview(f)[i : i + 65536])
                await writer.drain()
        reply = json.loads(await reader.readline())
        if reply.get("ok") is not True:
            raise ValueError("worker unavailable")
        return reply.get("box")
    finally:
        writer.close()


async def _refresh_worker(storage, version, ids):
    # A process can start just after the gateway.
    for attempt in range(3):
        try:
            async with asyncio.timeout(5.0):
                frames = await _frames(storage, ids) if ids else []
                if generation(storage) != version:
                    return
                await _send(storage, "prime" if ids else "clear", frames)
            return
        except Exception as exc:
            if attempt == 2:
                log.warning("face preparation skipped type=%s", type(exc).__name__)
                return
            await asyncio.sleep(0.5 * (attempt + 1))


async def classify(storage, record):
    """Only the bounded broker calls this, outside the chat join."""
    version = generation(storage)
    ids = getattr(storage, "_face_ids", ())
    if not ids:
        return None
    try:
        async with asyncio.timeout(1.85):
            frames = await _frames(storage, ids, record)
            if generation(storage) != version:
                return None
            digest = await asyncio.to_thread(lambda: hashlib.sha256(frames[-1]).hexdigest())
            box = await _send(storage, "match", frames)
            if box is not None and (
                not isinstance(box, list)
                or len(box) != 2
                or not all(type(n) is int and 0 <= n <= 1000 for n in box)
            ):
                return None
            if generation(storage) == version:
                return {"sha256": digest, "box": box}
    except Exception as exc:
        log.info("face match skipped type=%s", type(exc).__name__)
    return None
