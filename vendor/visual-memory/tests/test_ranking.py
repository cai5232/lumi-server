import tempfile
import unittest
from unittest.mock import AsyncMock, patch

import numpy as np

from visual_memory import LinkState, VisualMemory

MODEL_VERSION = "test-space"


class Backend:
    model_id = MODEL_VERSION

    async def embed_text(self, q):
        raise OSError("offline")


class VisualLookupTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = VisualMemory(self.tmp.name, Backend(), self)
        self.bucket_sources = {}
        self.superseded = set()

    async def resolve(self, mids):
        def status(n):
            pairs = self.bucket_sources.get(n, ())
            return LinkState(
                tuple(k for k, flag in pairs),
                tuple(k for k, flag in pairs if flag),
                n in self.superseded,
            )

        return {m: status(int(m[1:])) for m in mids if m.startswith("m") and m[1:].isdigit()}

    async def asyncTearDown(self):
        await self.store.close()
        self.tmp.cleanup()

    def add_event(self, n, text, *, date=None, sha=None, retired=False):
        mid = f"m{n}"
        sha = sha or f"{n:064x}"
        date = date or f"2026-01-{(n % 28) + 1:02d}T00:00:00Z"
        vec = np.array([1.0, 0.0], dtype="<f4").tobytes()
        with self.store.connect() as db:
            db.execute(
                "INSERT INTO events(message_id,conversation_id,channel_id,created_at,text,retired) VALUES(?,?,?,?,?,?)",
                (mid, "c", "ch", date, text, int(retired)),
            )
            db.execute(
                "INSERT INTO attachments(message_id,attachment_id,sha,ordinal) VALUES(?,?,?,0)",
                (mid, f"a{n}", sha),
            )
            db.execute(
                "INSERT OR IGNORE INTO images(sha,model,vector,caption,updated) VALUES(?,?,?,?,0)",
                (sha, MODEL_VERSION, vec, ""),
            )
        self.store._invalidate([mid])
        return mid, sha

    async def test_single_two_character_chinese_noun_matches_event_text(self):
        self.add_event(1, "桌面上的水杯")
        got = await self.store.lookup({"query": "水杯"})
        self.assertIn("m1", [x["message_id"] for x in got["items"]])

    async def test_filters_are_applied_before_top_twelve_limit(self):
        for n in range(1, 19):
            self.add_event(n, "猫咪照片", date=f"2026-02-{n:02d}T00:00:00Z")
        # Only the oldest matching event belongs to this bucket and date interval.
        self.bucket_sources = {n: [("target", False)] for n in (1,)}
        got = await self.store.lookup(
            {
                "query": "猫咪",
                "after": "2026-02-01T00:00:00Z",
                "before": "2026-02-02T00:00:00Z",
                "bucket_id": "target",
            }
        )
        self.assertEqual([x["message_id"] for x in got["items"]], ["m1"])

    async def test_exact_open_requires_live_matching_attachment(self):
        self.add_event(1, "猫咪")
        self.add_event(2, "猫咪", retired=True)
        missing = await self.store.lookup({"message_id": "absent", "ordinal": 0})
        retired = await self.store.lookup({"message_id": "m2", "ordinal": 0})
        self.assertEqual(missing["items"], [])
        self.assertEqual(retired["items"], [])

    async def test_earlier_cutoff_excludes_later_event(self):
        self.add_event(1, "猫咪", date="2026-01-01T00:00:00Z")
        self.add_event(2, "猫咪", date="2026-01-03T00:00:00Z")
        got = await self.store.lookup({"query": "猫咪", "before": "2026-01-02T00:00:00Z"})
        self.assertEqual([x["message_id"] for x in got["items"]], ["m1"])

    async def test_similar_to_excludes_same_sha_attachment(self):
        _, sha = self.add_event(1, "猫咪")
        self.add_event(2, "猫咪", sha=sha)
        self.add_event(3, "猫咪")
        got = await self.store.lookup({"similar_to": {"message_id": "m1", "ordinal": 0}})
        self.assertNotIn("m1", [x["message_id"] for x in got["items"]])
        self.assertNotIn("m2", [x["message_id"] for x in got["items"]])

    async def test_archived_bucket_can_be_used_for_manual_lookup(self):
        self.add_event(1, "猫咪照片")
        self.bucket_sources = {1: [("archive", True)]}
        got = await self.store.lookup({"query": "猫咪", "bucket_id": "archive"})
        self.assertEqual([x["message_id"] for x in got["items"]], ["m1"])

    async def test_raw_superseded_source_is_excluded(self):
        self.add_event(1, "猫咪")
        self.superseded = {1}
        got = await self.store.lookup({"query": "猫咪"})
        self.assertEqual(got["items"], [])

    def test_distinctive_terms(self):
        from visual_memory.core import _specific, terms

        clue = "灰色沙发上的植物"
        self.assertFalse(_specific(terms(clue) & terms("灰色头发上戴着饰品")))
        self.assertIn("三盘", _specific(terms("我选了三盘点心")))

    async def test_spurious_single_caption_word_does_not_win_manual_search(self):
        self.add_event(21, "")
        with self.store.connect() as db:
            db.execute("UPDATE images SET caption='背景有格子图案'")
        with patch.object(self.store.vision, "embed_text", new=AsyncMock(return_value=[0.0, 1.0])):
            self.assertEqual(
                (await self.store.lookup({"query": "花园里有格子衬衫的人"}))["items"], []
            )

    async def test_plain_visual_delivery_prefers_clear_evidence_and_does_not_force_ties(self):
        self.add_event(22, "实拍照片里有墨镜和蝴蝶结")
        result = await self.store.recall({"text": "我的墨镜和蝴蝶结呢"})
        self.assertTrue(result["items"][0]["attach"])
        self.add_event(23, "实拍照片里有墨镜和蝴蝶结")
        result = await self.store.recall({"text": "我的墨镜和蝴蝶结呢"})
        self.assertFalse(result["items"][0]["attach"])

    async def test_auto_rechecks_partial_clue_on_the_matching_picture_only(self):
        self.add_event(21, "背景有格子图案")
        self.add_event(22, "海面日落")
        with patch.object(
            self.store.vision, "embed_text", new=AsyncMock(return_value=[0.58, 0.8146])
        ):
            result = await self.store.recall({"text": "背景下面那张有格子衬衫的人物照片"})
            self.assertEqual([x["message_id"] for x in result["items"]], ["m21"])
        with patch.object(
            self.store.vision, "embed_text", new=AsyncMock(return_value=[0.45, 0.893])
        ):
            result = await self.store.recall({"text": "蓝天海岸边的格子毛巾照片"})
            self.assertFalse(result["items"])

    async def test_paging_retires_only_one_event(self):
        for n in range(260):
            self.add_event(n, f"项目 {n}")
        await self.store.warm()
        self.assertEqual(self.store.status()["pages"], 2)
        self.store.retire(["m257"], True)
        self.assertEqual(self.store.status()["dirty_pages"], 1)
        self.assertFalse((await self.store.lookup({"message_id": "m257", "ordinal": 0}))["items"])
        self.assertTrue((await self.store.lookup({"message_id": "m1", "ordinal": 0}))["items"])
