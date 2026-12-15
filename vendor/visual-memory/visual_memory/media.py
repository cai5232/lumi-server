"""Uploaded bytes and model input formats. Media IDs are local to one host scope."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import io
import sqlite3
import time
import uuid
from contextlib import closing
from pathlib import Path

from PIL import Image, ImageOps

from .types import normalize_time

FORMATS = {"JPEG": "image/jpeg", "PNG": "image/png", "GIF": "image/gif", "WEBP": "image/webp"}
MAX_BYTES = 8 * 1024 * 1024


def _read_image(raw):
    if not 0 < len(raw) <= MAX_BYTES:
        raise ValueError("Image must be at most 8 MiB")
    try:
        source = Image.open(io.BytesIO(raw))
    except Image.DecompressionBombError as exc:
        raise ValueError("Image exceeds size limit") from exc
    with source as image:
        if image.format not in FORMATS or image.width * image.height > 35_000_000:
            raise ValueError("Unsupported format or more than 35 MP")
        mime = FORMATS[image.format]
        image = ImageOps.exif_transpose(image)
        if image.mode in ("RGBA", "LA") or "transparency" in image.info:
            mask = image.convert("RGBA")
            image = Image.new("RGB", mask.size, "white")
            image.paste(mask, mask=mask.getchannel("A"))
        else:
            image = image.convert("RGB")
        return mime, image


def _jpeg(image, side, quality):
    image.thumbnail((side, side), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    image.save(out, format="JPEG", quality=quality, optimize=True, progressive=side > 768)
    return out.getvalue()


class Files:
    """Immutable attachment records. Draft files expire after seven days; run sweep periodically."""

    def __init__(self, root):
        self.root = Path(root).resolve() / "media"
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.db = self.root / "media.sqlite3"
        with closing(sqlite3.connect(self.db)) as c, c:
            c.execute("""CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, filename TEXT,
             mime_type TEXT, size INTEGER, created_at TEXT, sha256 TEXT, expires REAL)""")

    async def put(self, raw: bytes, filename="image"):
        return await asyncio.to_thread(self._put, raw, filename)

    def _put(self, raw, filename):
        mime, image = _read_image(raw)
        optimized = _jpeg(image, 1600, 90)
        aid = "img_" + uuid.uuid4().hex
        p = self.root / aid
        small = self.root / (aid + ".optimized.jpg")
        try:
            p.write_bytes(raw)
            small.write_bytes(optimized)
            with closing(sqlite3.connect(self.db)) as c, c:
                c.execute(
                    "INSERT INTO media VALUES(?,?,?,?,?,?,?)",
                    (
                        aid,
                        Path(filename).name[:160],
                        mime,
                        len(raw),
                        normalize_time(),
                        hashlib.sha256(raw).hexdigest(),
                        time.time() + 604800,
                    ),
                )
        except BaseException:
            p.unlink(missing_ok=True)
            small.unlink(missing_ok=True)
            raise
        return self._get(aid)

    def _get(self, aid):
        with closing(sqlite3.connect(self.db)) as c:
            c.row_factory = sqlite3.Row
            row = c.execute("SELECT * FROM media WHERE id=?", (aid,)).fetchone()
        if not row:
            return None
        path = self.root / row["id"]
        if not path.is_file() or path.is_symlink() or path.resolve().parent != self.root:
            return None
        optimized = self.root / (row["id"] + ".optimized.jpg")
        if optimized.is_symlink():
            return None
        return dict(
            row,
            kind="image",
            storage_path=str(path),
            optimized_path=str(self.root / (row["id"] + ".optimized.jpg")),
        )

    async def get(self, aid):
        return await asyncio.to_thread(self._get, aid)

    async def pin(self, ids):
        def save():
            with closing(sqlite3.connect(self.db)) as c, c:
                for aid in set(ids):
                    if not c.execute("UPDATE media SET expires=NULL WHERE id=?", (aid,)).rowcount:
                        raise FileNotFoundError(aid)

        await asyncio.to_thread(save)

    async def sweep(self):
        def cleanup():
            with closing(sqlite3.connect(self.db)) as c, c:
                c.execute("BEGIN IMMEDIATE")
                rows = c.execute("SELECT id FROM media WHERE expires<=?", (time.time(),)).fetchall()
                c.executemany("DELETE FROM media WHERE id=?", rows)
            for (aid,) in rows:
                for suffix in ("", ".optimized.jpg"):
                    (self.root / (aid + suffix)).unlink(missing_ok=True)
            return len(rows)

        return await asyncio.to_thread(cleanup)


def read(record, optimized=False):
    raw = Path(record["storage_path"]).read_bytes()
    if record.get("sha256") and hashlib.sha256(raw).hexdigest() != record["sha256"]:
        raise ValueError("Media content changed")
    opt = record.get("optimized_path")
    if optimized and opt and Path(opt).is_file():
        return Path(opt).read_bytes(), "image/jpeg"
    return raw, record["mime_type"]


def _encode(record, ordinal):
    raw, _ = read(record)
    opt = record.get("optimized_path")
    data = Path(opt).read_bytes() if opt and Path(opt).is_file() else raw
    _, image = _read_image(data)
    return dict(
        attachment_id=record["id"],
        ordinal=ordinal,
        sha256=hashlib.sha256(raw).hexdigest(),
        mime="image/jpeg",
        data=base64.b64encode(_jpeg(image, 768, 78)).decode(),
    )


async def encode(record, ordinal):
    return await asyncio.to_thread(_encode, record, ordinal)


def text_block(text):
    return {"type": "text", "text": text}


def image_block(record, optimized=True):
    data, mime = read(record, optimized)
    return {
        "type": "image_url",
        "image_url": {"url": f"data:{mime};base64," + base64.b64encode(data).decode()},
    }


def convert(blocks, wire="chat"):
    """Build Chat Completions, Responses, native base64 or MCP blocks from the same selection."""
    if wire not in ("chat", "responses", "native", "mcp"):
        raise ValueError("Unknown image protocol")
    if wire == "chat":
        return list(blocks)
    result = []
    for b in blocks:
        if b["type"] == "text":
            result.append(
                {"type": "input_text" if wire == "responses" else "text", "text": b["text"]}
            )
        elif b["type"] == "image_url":
            url = b["image_url"]["url"]
            if wire == "responses":
                result.append({"type": "input_image", "image_url": url})
            else:
                meta, data = url.split(",", 1)
                mime = meta.split(";")[0][5:]
                if wire == "native":
                    result.append(
                        {
                            "type": "image",
                            "source": {"type": "base64", "media_type": mime, "data": data},
                        }
                    )
                else:
                    result.append({"type": "image", "mimeType": mime, "data": data})
        else:
            raise ValueError("Expected a normalized media block")
    return result
