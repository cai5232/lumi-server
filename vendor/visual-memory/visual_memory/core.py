"""Visual evidence belongs to a sharing event, not a standalone memory bucket."""

import asyncio
import base64
import logging
import os
import re
import sqlite3
import time
from collections import OrderedDict, defaultdict
from contextlib import contextmanager

import numpy as np

from .types import LinkState, MemoryPort, Vision

log = logging.getLogger(__name__)

TTL = 600
MAX_CACHE = 128
PHOTO = re.compile(
    r"图片|照片|截图|图案|相片|合照|合影|画像|插画|哪张|那张|几张|张图|张照|图[里上中]|看过的|发过的|picture|image|photo|screenshot",
    re.I,
)
NUMERALS = "一二三四五六七八九"
ORDINAL = re.compile(
    r"第\s*([1-9一二三四五六七八九])\s*(?:张|幅)|\b(?:image|photo)\s*([1-9])\b", re.I
)
SCHEMA = """
CREATE TABLE IF NOT EXISTS images(
 sha TEXT PRIMARY KEY,model TEXT NOT NULL,vector BLOB NOT NULL,
 caption TEXT NOT NULL DEFAULT '',updated REAL NOT NULL);
CREATE TABLE IF NOT EXISTS events(message_id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL,
 channel_id TEXT NOT NULL,created_at TEXT NOT NULL,text TEXT NOT NULL,retired INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS attachments(message_id TEXT NOT NULL REFERENCES events(message_id),
 attachment_id TEXT NOT NULL,sha TEXT NOT NULL,ordinal INTEGER NOT NULL,PRIMARY KEY(message_id,ordinal));
CREATE INDEX IF NOT EXISTS attachments_sha ON attachments(sha);
CREATE TABLE IF NOT EXISTS followups(followup_id TEXT PRIMARY KEY,parent_message_id TEXT NOT NULL,
 ordinal INTEGER NOT NULL,evidence TEXT NOT NULL,created_at TEXT NOT NULL,retired INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS by_parent ON followups(parent_message_id,ordinal,created_at DESC);
CREATE INDEX IF NOT EXISTS by_date ON events(created_at DESC);
"""


# Only corroborated clues justify attaching an old picture to ordinary chat.
# A weak candidate can be offered as text, never as proof of identity.
IMAGE_CANDIDATE = 0.70
SEMANTIC_FLOOR = 0.60
PARTIAL_TEXT_FLOOR = 0.565
_GENERIC = set(
    "画面 内容 男性 女性 背景 人物 角色 主体 颜色 文字 特征 左下 右下 左上 右上 上方 下方 上角 下角 角有 旁边 右侧 左侧 中间 上有 下面 上面 面有 一张 一个 两个 那个 这张 还有 白底 站在 对比 以前 穿着 带着 戴着 披着 手持 配有 造型 画中 身穿 人物 头发 服装 装饰 图片".split()
)


def _specific(tokens):
    # A single colour, particle or location suffix shared by two unrelated
    # phrases is weak evidence. Preserve count + unit for explicit lookups.
    def strong(t):
        if t in _GENERIC:
            return False
        if len(t) != 2:
            return True
        if t[0] in "一二两三四五六七八九十" and t[1] in "张碟盘只双套条杯份块":
            return True
        return not (
            t[1] in "色有的和上下里中旁前后边"
            or t[0] in "色有的一二两三四五六七八九十"
            or (t[0] in "穿戴披系配带" and t[1] in "黑白红青黄蓝绿紫粉棕灰银金米橙")
        )

    return {t for t in tokens if strong(t)}


_COUNT = re.compile(r"[2-9二两三四五六七八九十][个张碟盘只件幅双套条杯份块]")
_PALETTE = "黑白红青黄蓝绿紫粉棕灰银金米橙"
_DUAL_COLOR = re.compile(r"([" + _PALETTE + r"])([" + _PALETTE + r"])")


def _supports_color_pair(query, keys):
    return any(
        left != right and left + "色" in keys and right + "色" in keys
        for left, right in _DUAL_COLOR.findall(query)
    )


def terms(value):
    # Avoid common conversation particles and generic visual requests as lexical anchors.
    value = PHOTO.sub(" ", str(value).lower())
    value = re.sub(
        r"以前|想起|之前|还记得|记得|看看|什么|哪一个|是什么|刚才|给我|给你|我发|上次|那次|这个|那个|帮我|好看|怎么|能不能|[我你她的了呀吗呢吧啊]",
        " ",
        value,
    )
    value = re.sub(r"([一二两三四五六七八九十0-9]+[个张碟盘只件幅双套条杯份块])", r" \1 ", value)
    result = set()
    for w in re.findall(r"[a-z0-9]{3,}|[\u4e00-\u9fff]{2,}", value):
        if w.isascii():
            if w not in {
                "the",
                "did",
                "what",
                "this",
                "that",
                "you",
                "show",
                "with",
                "from",
                "your",
            }:
                result.add(w)
        else:
            result.update(w[i : i + 2] for i in range(len(w) - 1))
    return result


class VisualMemory:
    def __init__(self, state_dir, vision: Vision, memory: MemoryPort | None = None):
        os.makedirs(state_dir, exist_ok=True)
        self.path = os.path.join(state_dir, "visual_memory.sqlite")
        self.vision = vision
        self.model_id = vision.model_id
        if not isinstance(self.model_id, str) or not self.model_id:
            raise ValueError("vision.model_id required")
        self.memory = memory
        self._cache = OrderedDict()
        self._pending = {}
        self._near = {}
        self._generation = 0
        self._slots = asyncio.Semaphore(3)
        self._caption_slots = asyncio.Semaphore(2)
        self._lock = asyncio.Lock()
        self._pages = {}
        self._dirty = set()
        self._initialized = False
        with self.connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(SCHEMA)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=1)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def _prune(self):
        now = time.monotonic()
        for key, value in list(self._cache.items()):
            if value[0] <= now:
                del self._cache[key]
        while len(self._cache) > MAX_CACHE:
            self._cache.popitem(last=False)
        for k in list(self._near):
            if k not in self._cache:
                self._near.pop(k, None)

    async def _encode(self, sha, im):
        try:
            with self.connect() as db:
                row = db.execute(
                    "SELECT vector, caption FROM images WHERE sha=? AND model=?",
                    (sha, self.model_id),
                ).fetchone()
            if row:
                vec, caption = row
            else:
                data = im.get("data")
                mime = im.get("mime", "image/jpeg")
                if not data or len(data) > 4_000_000 or mime not in ("image/jpeg", "image/png"):
                    return None
                async with self._slots:
                    values = await self.vision.embed_image(
                        base64.b64decode(data, validate=True), mime
                    )
                vec = self._vector_bytes(values)
                caption = ""
            self._cache[sha] = (time.monotonic() + TTL, vec, caption)
            self._prune()
            return vec
        except Exception as exc:
            log.warning("visual preparation failed type=%s", type(exc).__name__)
            return None
        finally:
            self._pending.pop(sha, None)

    async def _vector(self, im):
        sha = str(im.get("sha256", ""))
        if not re.fullmatch("[0-9a-f]{64}", sha):
            return None
        self._prune()
        if sha in self._cache:
            self._cache.move_to_end(sha)
            return self._cache[sha][1]
        if sha not in self._pending:
            if len(self._pending) >= 32:
                return None
            self._pending[sha] = asyncio.create_task(self._encode(sha, im))
        return await asyncio.shield(self._pending[sha])

    async def prepare(self, items):
        items = items[:9]
        vectors = await asyncio.gather(*(self._vector(im) for im in items))
        # Cache content neighbours only. Time, message and branch checks run after send.
        async with self._lock:
            await self._load_pages()
            gen = self._generation
            for im, vector in zip(items, vectors):
                sha = im.get("sha256")
                if vector and sha not in self._near:
                    hits = await asyncio.to_thread(self._neighbors, vector)
                    if gen == self._generation and sha in self._cache:
                        self._near[sha] = hits
        return [
            {"sha256": im.get("sha256"), "ready": vec is not None}
            for im, vec in zip(items, vectors)
        ]

    async def _caption(self, im):
        sha = im["sha256"]
        cached = self._cache.get(sha)
        if not cached or cached[2] or not im.get("data"):
            return
        async with self._caption_slots:
            try:
                text = await self.vision.caption(
                    base64.b64decode(im["data"], validate=True), im.get("mime", "image/jpeg")
                )
                if sha in self._cache:
                    self._cache[sha] = (cached[0], cached[1], text.strip()[:850])
            except Exception as exc:
                log.warning("visual caption skipped type=%s", type(exc).__name__)

    async def commit(self, b):
        mid, conv, created = b.get("message_id"), b.get("conversation_id"), b.get("created_at")
        images = b.get("images", [])
        if not mid or not conv or not created or not 1 <= len(images) <= 9:
            raise ValueError("invalid event")
        await self.prepare(images)
        unique = {im["sha256"]: im for im in images}
        await asyncio.gather(*(self._caption(im) for im in unique.values()))
        missing = False
        with self.connect() as db:
            db.execute(
                """INSERT INTO events(message_id,conversation_id,channel_id,created_at,text)
              VALUES(?,?,?,?,?) ON CONFLICT(message_id) DO NOTHING""",
                (mid, conv, b.get("channel_id", ""), created, str(b.get("text", ""))[:4000]),
            )
            for im in images:
                sha, idx, aid = im["sha256"], int(im.get("ordinal", 0)), im.get("attachment_id")
                if not aid or not 0 <= idx < 9 or not re.fullmatch("[0-9a-f]{64}", sha):
                    raise ValueError("invalid attachment")
                db.execute(
                    "INSERT OR IGNORE INTO attachments VALUES(?,?,?,?)", (mid, aid, sha, idx)
                )
                cached = self._cache.get(sha)
                if cached:
                    db.execute(
                        """INSERT INTO images(sha,model,vector,caption,updated) VALUES(?,?,?,?,?)
                       ON CONFLICT(sha) DO UPDATE SET model=excluded.model,vector=excluded.vector,
                       caption=coalesce(nullif(excluded.caption,''),images.caption),updated=excluded.updated""",
                        (sha, self.model_id, cached[1], cached[2], time.time()),
                    )
                elif im.get("data"):
                    missing = True
        self._invalidate([mid])
        return {"ok": not missing, "count": len(images)}

    def followup(self, b):
        pid = b.get("parent_image_message_id")
        mid = b.get("followup_id") or b.get("message_id")
        text = str(b.get("text", ""))[:1600]
        created = str(b.get("created_at", ""))
        matches = ORDINAL.findall(text)
        with self.connect() as db:
            parent = db.execute(
                "SELECT * FROM events WHERE message_id=? AND retired=0 AND created_at<?",
                (pid, created),
            ).fetchone()
            if (
                not mid
                or not parent
                or parent["conversation_id"] != b.get("conversation_id", parent["conversation_id"])
            ):
                return {"ok": True, "linked": False}
            ordinals = [
                r[0]
                for r in db.execute(
                    "SELECT ordinal FROM attachments WHERE message_id=? ORDER BY ordinal", (pid,)
                )
            ]
            if "ordinal" in b:
                idx = int(b["ordinal"])
            elif len(matches) == 1:
                n = "".join(matches[0])
                pos = int(n) - 1 if n.isdigit() else NUMERALS.index(n)
                idx = ordinals[pos] if pos < len(ordinals) else -1
            elif (
                len(ordinals) == 1
                and not matches
                and re.search(
                    r"这张|那张|图中|照片|选了|买了|最后选|决定买|就是它|这是|这个是", text
                )
            ):
                idx = ordinals[0]
            else:
                idx = -1
            if idx not in ordinals:
                return {"ok": True, "linked": False}
            db.execute(
                """INSERT OR IGNORE INTO followups(followup_id,parent_message_id,ordinal,evidence,created_at)
                          VALUES(?,?,?,?,?)""",
                (mid, pid, idx, text, created),
            )
        self._invalidate([pid])
        return {"ok": True, "linked": True, "message_id": pid, "followup_id": mid, "ordinal": idx}

    def retire(self, ids, retired):
        with self.connect() as db:
            args = [(int(retired), mid) for mid in ids[:500]]
            db.executemany("UPDATE events SET retired=? WHERE message_id=?", args)
            db.executemany("UPDATE followups SET retired=? WHERE followup_id=?", args)
        self._invalidate(ids[:500])
        return {"ok": True, "count": len(args)}

    PAGE_SIZE = 256

    def _invalidate(self, mids):
        if not mids:
            return
        self._generation += 1
        self._near.clear()
        with self.connect() as db:
            marks = ",".join("?" * len(mids))
            for r in db.execute(
                f"""SELECT (rowid-1)/{self.PAGE_SIZE} FROM events
                    WHERE message_id IN ({marks}) OR message_id IN
                    (SELECT parent_message_id FROM followups WHERE followup_id IN ({marks}))""",
                (*mids, *mids),
            ):
                self._dirty.add(r[0])

    async def _load_pages(self):
        # One writer per process; commits can arrive while a page loads. Never
        # clear a newer invalidation when an older snapshot finishes.
        if not self._initialized:
            with self.connect() as db:
                n = db.execute("SELECT coalesce(max(rowid),0) FROM events").fetchone()[0]
            self._dirty.update(range((n + self.PAGE_SIZE - 1) // self.PAGE_SIZE))
            self._initialized = True
        for number in sorted(self._dirty):
            self._dirty.discard(number)
            try:
                page = await asyncio.to_thread(self._page, number)
                self._pages[number] = page
            except BaseException:
                self._dirty.add(number)
                raise

    async def warm(self):
        try:
            async with self._lock:
                await self._load_pages()

        except Exception as exc:
            log.warning("visual warm failed type=%s", type(exc).__name__)

    def _page(self, number):
        low = number * self.PAGE_SIZE + 1
        high = low + self.PAGE_SIZE - 1
        with self.connect() as db:
            ids, vectors = [], []
            for r in db.execute(
                """SELECT DISTINCT i.sha,i.vector FROM events e
                    JOIN attachments a ON a.message_id=e.message_id JOIN images i ON i.sha=a.sha
                    WHERE e.rowid BETWEEN ? AND ? AND e.retired=0 AND i.model=?""",
                (low, high, self.model_id),
            ):
                v = np.frombuffer(r["vector"], dtype="<f4")
                if v.size and np.isfinite(v).all() and (not vectors or v.size == vectors[0].size):
                    ids.append(r["sha"])
                    vectors.append(v)
            rows = [
                dict(r)
                for r in db.execute(
                    """SELECT e.message_id,e.conversation_id,e.channel_id,
              e.created_at,e.text,a.attachment_id,a.ordinal,a.sha,i.caption FROM events e
              JOIN attachments a ON a.message_id=e.message_id LEFT JOIN images i ON i.sha=a.sha
              WHERE e.rowid BETWEEN ? AND ? AND e.retired=0 ORDER BY e.created_at DESC""",
                    (low, high),
                )
            ]
            linked = defaultdict(list)
            for r in db.execute(
                """SELECT f.* FROM events e JOIN followups f ON f.parent_message_id=e.message_id WHERE e.rowid BETWEEN ? AND ? AND f.retired=0 ORDER BY f.created_at DESC""",
                (low, high),
            ):
                linked[r["parent_message_id"], r["ordinal"]].append(dict(r))
        matrix = np.stack(vectors) if vectors else np.empty((0, 0), dtype=np.float32)
        if vectors:
            matrix /= np.maximum(np.linalg.norm(matrix, axis=1, keepdims=True), 1e-9)
        index = defaultdict(list)
        by_sha = defaultdict(list)
        for n, row in enumerate(rows):
            by_sha[row["sha"]].append(n)
            key = row["message_id"], row["ordinal"]
            row["_links"] = linked.get(key, [])
            row["_terms"] = terms(row["text"] + " " + (row["caption"] or ""))
            row["_keys"] = row["_terms"] | {
                t for link in row["_links"] for t in terms(link["evidence"])
            }
            for t in row["_keys"]:
                index[t].append(n)
        return ids, matrix, rows, by_sha, index

    @staticmethod
    def _vector_bytes(values):
        v = np.asarray(values, dtype="<f4")
        if v.ndim != 1 or not v.size or not np.isfinite(v).all() or not np.linalg.norm(v) > 0:
            raise ValueError("invalid embedding")
        return v.tobytes()

    async def _visibility(self, ids):
        ids = list(dict.fromkeys(ids))
        states = await self.memory.resolve(ids) if self.memory is not None and ids else {}
        links = {}
        retired = set()
        for mid in ids:
            status = states.get(mid, LinkState())
            if status.retired:
                retired.add(mid)
            links[mid] = [(key, key in status.archived) for key in status.bucket_ids]
        return retired, links

    async def is_visible(self, rows, text):
        """Recheck host changes between speculative lookup and dispatch."""
        if self.memory is None:
            return rows

        def ids(row):
            return [row[k] for k in ("message_id", "followup_id") if row.get(k)]

        retired, links = await self._visibility([mid for row in rows for mid in ids(row)])
        allowed = []
        for row in rows:
            if retired.intersection(ids(row)):
                continue
            flags = [cold for mid in ids(row) for _, cold in links.get(mid, ())]
            if flags and all(flags) and not PHOTO.search(text) and row.get("match") != "exact":
                continue
            allowed.append(row)
        return allowed

    async def close(self):
        tasks = list(self._pending.values())
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        self._cache.clear()
        self._pending.clear()
        self._near.clear()

    def _neighbors(self, vector):
        v = np.frombuffer(vector, dtype="<f4")
        v = v / max(float(np.linalg.norm(v)), 1e-9)
        scores = {}
        for ids, matrix, *_ in tuple(self._pages.values()):
            if len(matrix) and matrix.shape[1] == len(v):
                sims = np.einsum("ij,j->i", matrix, v)
                for i in np.flatnonzero(sims >= IMAGE_CANDIDATE):
                    scores[ids[i]] = min(0.999, float(sims[i]))
        return sorted(scores.items(), key=lambda pair: pair[1], reverse=True)[:32]

    def _rank(self, b, vectors, semantic):
        hits = []
        for page in tuple(self._pages.values()):
            hits.extend(self._rank_page(page, b, vectors, semantic))
        hits.sort(key=lambda r: (r["score"], r["match"] == "exact", r["created_at"]), reverse=True)
        return hits[:64]

    def _rank_page(self, page, b, vectors, semantic):
        ids, matrix, rows, by_sha, index = page
        query = str(b.get("text", "")).strip().lower()
        hints = terms(query)
        explicit = bool(PHOTO.search(query))
        matched = {}
        for t in hints:
            for n in index.get(t, ()):
                matched.setdefault(n, (0.0, "text"))

        def offer(sha, score, method):
            for n in by_sha.get(sha, ()):
                if score > matched.get(n, (0, ""))[0]:
                    matched[n] = score, method

        for im in b.get("images") or []:
            offer(im.get("sha256"), 1.0, "exact")
            for sha, score in b.get("_near", {}).get(im.get("sha256"), ()):
                offer(sha, score, "visual")
        for blob in vectors:
            v = np.frombuffer(blob, dtype="<f4")
            if not len(matrix) or len(v) != matrix.shape[1]:
                continue
            scores = np.einsum("ij,j->i", matrix, v / max(float(np.linalg.norm(v)), 1e-9))
            # The lower floor is only available to the same picture that
            # independently matched a specific textual clue.
            if semantic and b.get("_partial") in by_sha:
                partial = b["_partial"]
                if partial in ids:
                    sim = float(scores[ids.index(partial)])
                    if sim >= PARTIAL_TEXT_FLOOR:
                        offer(partial, sim, "semantic")
            for i in np.argpartition(-scores, min(31, len(scores) - 1))[:32]:
                if scores[i] >= (PARTIAL_TEXT_FLOOR if semantic else IMAGE_CANDIDATE):
                    offer(
                        ids[i], min(0.999, float(scores[i])), "semantic" if semantic else "visual"
                    )
        excluded = set(b.get("exclude_ids") or []) | {b.get("message_id")}
        cutoff = b.get("before") or "9999"
        if explicit and not b.get("images") and not hints and not vectors and not matched:
            for n in range(min(12, len(rows))):
                matched[n] = (0.52, "recent")
        ranked = []
        for n, (score, match) in matched.items():
            row = rows[n]
            if row["message_id"] in excluded or row["created_at"] >= cutoff:
                continue
            if b.get("rewrite") and b["conversation_id"] != row["conversation_id"]:
                continue
            link = next(
                (
                    x
                    for x in row["_links"]
                    if x["created_at"] < cutoff and x["followup_id"] not in excluded
                ),
                None,
            )
            distinct = hints & (row["_terms"] | (terms(link["evidence"]) if link else set()))
            anchors = _specific(distinct)
            objects = {t for t in anchors if t[0] not in "一二两三四五六七八九十"}
            # Counts and colour pairs can disambiguate objects but cannot
            # retrieve a picture on their own.
            paired = bool(anchors and _supports_color_pair(query, row["_terms"]))
            quantity = any(_COUNT.fullmatch(t) for t in distinct)
            if semantic and match == "semantic":
                if not quantity and not anchors and score < SEMANTIC_FLOOR:
                    continue
                if quantity:
                    score = min(0.99, score + 0.06)
            if (
                not semantic
                and anchors
                and (
                    paired
                    or len(distinct) >= 2
                    or explicit
                    or any(t.isascii() for t in anchors)
                    or hints == distinct
                )
            ):
                lex = min(
                    0.97,
                    0.55
                    + 0.09 * min(4, len(anchors))
                    + 0.02 * min(len(distinct) - len(anchors), 3)
                    + 0.06 * len(distinct) / max(1, len(hints)),
                )
                if lex > score:
                    score, match = lex, "text"
            if not score:
                continue
            hit = {k: v for k, v in row.items() if not k.startswith("_") and k != "sha"}
            if link:
                hit.update(followup_id=link["followup_id"], related_text=link["evidence"])
            hit.update(
                score=score,
                match=match,
                clue_only=bool(
                    match == "semantic" and not (quantity or anchors or distinct) and score < 0.64
                ),
                corroborated=bool(
                    paired
                    or len(objects) >= 2
                    or (objects and any(key.endswith("色") for key in distinct))
                ),
            )
            ranked.append(hit)
        ranked.sort(
            key=lambda r: (r["score"], r["match"] == "exact", r["created_at"]), reverse=True
        )
        return ranked[:64]

    async def recall(self, b):
        query = str(b.get("text", "")).strip()
        images = b.get("images") or []
        if not images and not query:
            return {"ok": True, "items": []}
        values = await asyncio.gather(*(self._vector(im) for im in images[:9]))
        explicit = bool(PHOTO.search(query))
        async with self._lock:
            await self._load_pages()
            b = dict(
                b,
                _partial=None,
                _near={
                    im["sha256"]: self._near[im["sha256"]]
                    for im in images
                    if im.get("sha256") in self._near
                },
            )
            vectors = [
                v for im, v in zip(images, values) if v and im.get("sha256") not in b["_near"]
            ]
            ranked = await asyncio.to_thread(self._rank, b, vectors, False)
        # A lone word shared with a long description can be incidental.
        # Verify it against the picture before attaching it to an explicit query.
        weak = (
            len(ranked) == 1
            and ranked[0]["match"] == "text"
            and not ranked[0]["corroborated"]
            and len(terms(query)) > 5
        )
        if weak:
            first = ranked[0]
            with self.connect() as db:
                match = db.execute(
                    "SELECT sha FROM attachments WHERE message_id=? AND ordinal=?",
                    (first["message_id"], first["ordinal"]),
                ).fetchone()
            if match:
                b = dict(b, _partial=match["sha"])
        if (
            explicit
            and self._pages
            and not images
            and (weak or not ranked)
            and terms(query)
            and callable(getattr(self.vision, "embed_text", None))
        ):
            ranked = []
            try:
                vec = await self.vision.embed_text(query[:500])
                async with self._lock:
                    ranked = await asyncio.to_thread(self._rank, b, [self._vector_bytes(vec)], True)
            except Exception:
                pass
        if not ranked:
            return {"ok": True, "items": []}
        mids = list({x[k] for x in ranked for k in ("message_id", "followup_id") if x.get(k)})
        retired, sources = await self._visibility(mids)
        results = []
        for hit in ranked:
            refs = [mid for mid in (hit["message_id"], hit.get("followup_id")) if mid]
            if any(x in retired for x in refs):
                continue
            links = [pair for ref in refs for pair in sources.get(ref, ())]
            active = [k for k, cold in links if not cold]
            if links and not active and not explicit and hit["match"] != "exact":
                continue
            hit.update(bucket_ids=active, archived=bool(links and not active))
            results.append(hit)
            if len(results) >= 12:
                break
        if results:
            top = results[0]
            runner = results[1]["score"] if len(results) > 1 else 0.0
            lead = top["score"] - runner
            top["attach"] = bool(
                top["match"] == "exact"
                or (
                    top["match"] == "visual"
                    and (top["score"] >= 0.80 or (top["score"] >= 0.75 and lead >= 0.05))
                )
                or (top["match"] == "text" and top["corroborated"] and lead >= 0.045)
            )
        return {"ok": True, "items": results}

    def _manual_candidates(self, pages, b, query, query_vector, links, retired):
        """Read a stable snapshot. Apply provenance and filters before limiting."""
        after, before = b.get("after") or "", b.get("before") or "9999"
        exact, bucket = b.get("message_id"), b.get("bucket_id")
        ref = b.get("similar_to")
        keys = terms(query)

        def allowed(mid):
            return mid not in retired

        ref_sha = None
        reference = None
        if ref:
            if not allowed(ref["message_id"]):
                return []
            with self.connect() as db:
                match = db.execute(
                    """SELECT a.sha,i.vector FROM attachments a
                    JOIN events e ON e.message_id=a.message_id
                    JOIN images i ON i.sha=a.sha AND i.model=?
                    WHERE e.retired=0 AND a.message_id=? AND a.ordinal=?""",
                    (self.model_id, ref["message_id"], ref["ordinal"]),
                ).fetchone()
            if not match:
                return []
            ref_sha = match["sha"]
            reference = np.frombuffer(match["vector"], dtype="<f4")

        def cosine(matrix, vector):
            if vector is None or not len(matrix) or len(vector) != matrix.shape[1]:
                return {}
            v = vector / max(float(np.linalg.norm(vector)), 1e-9)
            return np.einsum("ij,j->i", matrix, v)

        hits = []
        for ids, matrix, rows, _, _ in pages:
            semantic = dict(zip(ids, cosine(matrix, query_vector)))
            similar = dict(zip(ids, cosine(matrix, reference)))
            for row in rows:
                mid, ordinal, sha = row["message_id"], row["ordinal"], row["sha"]
                if not allowed(mid) or not after <= row["created_at"] < before:
                    continue
                if exact and (mid != exact or ordinal != b["ordinal"]):
                    continue
                if ref and (sha == ref_sha or similar.get(sha, -1) < IMAGE_CANDIDATE):
                    continue
                follow = next(
                    (
                        x
                        for x in row["_links"]
                        if allowed(x["followup_id"]) and x["created_at"] < before
                    ),
                    None,
                )
                refs = [mid] + ([follow["followup_id"]] if follow else [])
                linked = {bid: cold for key in refs for bid, cold in links.get(key, ())}
                if bucket and bucket not in linked:
                    continue

                how, score = ("exact", 1.0) if exact else ("event", 0.5)
                if query:
                    text = (
                        row["text"]
                        + " "
                        + (row["caption"] or "")
                        + " "
                        + (follow["evidence"] if follow else "")
                    ).lower()
                    common = keys & (
                        row["_terms"] | (terms(follow["evidence"]) if follow else set())
                    )
                    quantity = any(_COUNT.fullmatch(t) for t in common)
                    overlap = len(_specific(common))
                    literal = query in text
                    sem = float(semantic.get(sha, 0.0))
                    if not (
                        literal
                        or overlap
                        or sem >= SEMANTIC_FLOOR
                        or (quantity and sem >= PARTIAL_TEXT_FLOOR)
                    ):
                        continue
                    if (
                        query_vector is not None
                        and not literal
                        and overlap == 1
                        and len(keys) > 5
                        and sem < PARTIAL_TEXT_FLOOR
                        and not (
                            keys & terms(row["text"] + " " + (follow["evidence"] if follow else ""))
                        )
                    ):
                        continue
                    # Preserve lexical evidence and distinguish a full phrase
                    # from a shared colour or garment in a different picture.
                    score = (
                        0.65 * max(0.0, sem)
                        + 0.13 * literal
                        + 0.22 * min(1.0, overlap / 2)
                        + 0.04 * quantity
                    )
                    how = "text" if literal or overlap else "semantic"
                if ref:
                    sim = float(similar[sha])
                    score = 0.6 * sim + 0.4 * score if query else sim
                    how = "visual"
                hit = {k: v for k, v in row.items() if not k.startswith("_") and k != "sha"}
                if follow:
                    hit.update(followup_id=follow["followup_id"], related_text=follow["evidence"])
                hit.update(
                    bucket_ids=sorted(linked),
                    archived=bool(linked and all(linked.values())),
                    score=round(min(1.0, score), 6),
                    match=how,
                )
                hits.append(hit)
        hits.sort(key=lambda h: (h["score"], h["created_at"], -h["ordinal"]), reverse=True)
        return hits[:12]

    async def lookup(self, b):
        """Explicit, read-only lookup. Does not alter prewarm, cooldown or automatic recall."""
        query = str(b.get("query") or "").strip().lower()
        ref, exact = b.get("similar_to"), b.get("message_id")
        if not (query or exact or ref or b.get("after") or b.get("before") or b.get("bucket_id")):
            raise ValueError("supply a search clue")
        if len(query) > 500 or (exact and (ref or query)):
            raise ValueError("invalid query")
        for pointer in (b if exact else None, ref):
            if pointer is not None and (
                not isinstance(pointer, dict)
                or not pointer.get("message_id")
                or type(pointer.get("ordinal")) is not int
                or not 0 <= pointer["ordinal"] < 9
            ):
                raise ValueError("invalid reference")
        query_vector = None
        if query and callable(getattr(self.vision, "embed_text", None)):
            try:
                values = await asyncio.wait_for(self.vision.embed_text(query[:550]), timeout=5)
                query_vector = np.frombuffer(self._vector_bytes(values), dtype="<f4")
            except Exception as exc:
                log.info("manual image search using text only, type=%s", type(exc).__name__)
        async with self._lock:
            await self._load_pages()
            pages = tuple(self._pages.values())
        ids = [
            mid
            for page in pages
            for row in page[2]
            for mid in [row["message_id"], *(x["followup_id"] for x in row["_links"])]
        ]
        retired, sources = await self._visibility(ids)
        result = await asyncio.to_thread(
            self._manual_candidates, pages, b, query, query_vector, sources, retired
        )
        return {"ok": True, "items": result}

    def status(self):
        self._prune()
        with self.connect() as db:
            return {
                "ok": True,
                "pages": len(self._pages),
                "dirty_pages": len(self._dirty),
                "cache_entries": len(self._cache),
                "in_flight": len(self._pending),
                **{
                    table: db.execute("SELECT count(*) FROM " + table).fetchone()[0]
                    for table in ("images", "events", "attachments", "followups")
                },
            }
