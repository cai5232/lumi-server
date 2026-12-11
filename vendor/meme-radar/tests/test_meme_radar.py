import json
import os
import tempfile
import unittest
from unittest import mock

import common
import providers


class JsonAndSeedTests(unittest.TestCase):
    def test_parse_json_with_fence_and_trailing_text(self):
        value = common.parse_json('```json\n{"is_meme": true, "name": "测试"}\n```\n补充说明')
        self.assertEqual(value["name"], "测试")

    def test_parse_json_array(self):
        self.assertEqual(common.parse_json('结果：[{"term": "例子"}]'), [{"term": "例子"}])

    def test_public_seed_has_78_entries_and_only_public_fields(self):
        with open(common.SEED_FILE, encoding="utf-8") as file:
            items = json.load(file)
        self.assertEqual(len(items), 78)
        for item in items:
            self.assertEqual(set(item), {"name", "aliases", "meaning", "origin", "example"})
            self.assertIsInstance(item["aliases"], list)

    def test_new_database_imports_seed_without_duplicates(self):
        with tempfile.TemporaryDirectory() as directory:
            database = os.path.join(directory, "db", "memes.db")
            seed = os.path.join(directory, "seed.json")
            items = [
                {"name": "第一条", "aliases": ["一"], "meaning": "甲", "origin": "乙", "example": "丙"},
                {"name": "第二条", "aliases": [], "meaning": "丁", "origin": "戊", "example": ""},
            ]
            with open(seed, "w", encoding="utf-8") as file:
                json.dump(items, file, ensure_ascii=False)
            with mock.patch.object(common, "DB_FILE", database), mock.patch.object(common, "SEED_FILE", seed):
                conn = common.db()
                try:
                    self.assertEqual(conn.execute("SELECT COUNT(*) FROM memes").fetchone()[0], 2)
                    self.assertEqual(common.import_seed(conn), (0, 2))
                    row = conn.execute("SELECT added_by, links FROM memes WHERE name='第一条'").fetchone()
                    self.assertEqual(row["added_by"], "seed")
                    self.assertEqual(row["links"], "[]")
                finally:
                    conn.close()


class ProviderTests(unittest.TestCase):
    def test_deepseek_native_response_extracts_search_and_links(self):
        data = {
            "choices": [{"message": {
                "content": '{"is_meme": true}',
                "server_tool_calls": [{"calls": [{
                    "type": "deepseek_web_search",
                    "kind": "search",
                    "status": "completed",
                    "sources": [{"url": "https://example.com/source"}],
                }]}],
                "annotations": [{"url_citation": {"url": "https://example.com/source"}}],
            }}],
            "usage": {"server_tool_use": {"tool_search": 1}},
        }
        text, usage, links, searched = providers.parse_deepseek_response(data)
        self.assertIn("is_meme", text)
        self.assertEqual(links, ["https://example.com/source"])
        self.assertTrue(searched)
        self.assertEqual(usage["server_tool_use"]["tool_search"], 1)

    def test_deepseek_request_uses_native_tool_without_json_mode(self):
        response = {
            "choices": [{"message": {"content": "{}", "server_tool_calls": []}}],
            "usage": {},
        }
        with mock.patch.dict(os.environ, {"DEEPSEEK_API_KEY": "unit-test-placeholder"}), \
                mock.patch.object(providers, "http_json", return_value=response) as request:
            providers.deepseek_chat("测试", web=True)
        body = request.call_args.args[1]
        self.assertEqual(body["model"], "deepseek-flash")
        self.assertEqual(body["tools"], [{"type": "deepseek_web_search"}])
        self.assertNotIn("response_format", body)
        self.assertEqual(body["thinking"], {"type": "disabled"})

    def test_gemini_response_extracts_grounding(self):
        data = {
            "candidates": [{
                "content": {"parts": [{"text": '{"name": "例子"}'}]},
                "groundingMetadata": {
                    "webSearchQueries": ["例子 是什么梗"],
                    "groundingChunks": [{"web": {"uri": "https://example.com/meme"}}],
                },
            }],
            "usageMetadata": {"totalTokenCount": 20},
        }
        text, usage, links, searched = providers.parse_gemini_response(data)
        self.assertEqual(text, '{"name": "例子"}')
        self.assertEqual(links, ["https://example.com/meme"])
        self.assertTrue(searched)
        self.assertEqual(usage["totalTokenCount"], 20)

    def test_native_lookup_rejects_answer_without_search(self):
        with mock.patch.object(common, "SEARCH_MODE", "deepseek"), \
                mock.patch.object(providers, "deepseek_chat", return_value=("{}", {}, [], False)):
            with self.assertRaisesRegex(RuntimeError, "未执行联网搜索"):
                common.lookup("测试说法")


if __name__ == "__main__":
    unittest.main()
