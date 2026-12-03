"""context.py prints the lines any bot can paste; serve.py hands them out over loopback HTTP."""
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import context  # noqa: E402
import serve  # noqa: E402

NOW = 1_800_000_000.0
CFG = {"enabled": True, "generation": 5, "device_id": "d", "source_crs": "wgs84"}
SNAP = {"generation": 5, "device_id": "d", "source_crs": "wgs84", "latitude": 23.123456, "longitude": 113.3,
        "accuracy_m": 18.4, "sampled_at": NOW - 40, "status": "ok",
        "address": {"text": "广州市榕南区某路", "lat": 23.1235, "lon": 113.3, "crs": "wgs84"}}


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        d = Path(self.dir.name)
        (d / "config.json").write_text(json.dumps(CFG))
        (d / "latest.json").write_text(json.dumps(SNAP))
        self.mod = context.load_formatter(d / "config.json", d / "latest.json", d / "places.json")
        self.dir_path = d

    def tearDown(self):
        self.dir.cleanup()


class Context(Base):
    def test_build_gives_the_line_and_the_snapshot(self):
        out = context.build(self.mod, NOW)
        self.assertTrue(out["context"].startswith("[位置] 附近：广州市榕南区某路；坐标：23.123456,113.300000（WGS-84）"))
        self.assertEqual(out["snapshot"]["generation"], 5)

    def test_switched_off_is_empty(self):
        (self.dir_path / "config.json").write_text(json.dumps(dict(CFG, enabled=False)))
        self.assertEqual(context.build(self.mod, NOW), {"context": "", "snapshot": None})

    def test_cli_json_flag(self):
        import contextlib
        import io
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            context.main(["--json", "--config", str(self.dir_path / "config.json"),
                          "--latest", str(self.dir_path / "latest.json"), "--places", str(self.dir_path / "places.json")])
        self.assertIn("context", json.loads(buf.getvalue()))


class Serve(Base):
    def start(self, token=None):
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), serve.make_handler(self.mod, token))
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.shutdown)
        return f"http://127.0.0.1:{httpd.server_address[1]}"

    def get(self, url, headers=None):
        req = urllib.request.Request(url, headers=headers or {})
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status, r.read().decode("utf-8")

    def test_routes(self):
        base = self.start()
        status, body = self.get(base + "/context")
        self.assertEqual(status, 200)
        self.assertTrue(body.startswith("[位置] "))
        status, body = self.get(base + "/latest")
        self.assertEqual(json.loads(body)["snapshot"]["device_id"], "d")
        self.assertEqual(self.get(base + "/health")[1], '{"ok": true}')
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.get(base + "/nope")
        self.assertEqual(e.exception.code, 404)
        (self.dir_path / "config.json").write_text(json.dumps(dict(CFG, enabled=False)))
        self.assertEqual(self.get(base + "/context")[0], 204)

    def test_token(self):
        base = self.start(token="s3cret")
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.get(base + "/context")
        self.assertEqual(e.exception.code, 401)
        self.assertEqual(self.get(base + "/context", {"Authorization": "Bearer s3cret"})[0], 200)
        self.assertEqual(self.get(base + "/latest?token=s3cret")[0], 200)
        self.assertEqual(self.get(base + "/health")[0], 200)  # health never needs the token


if __name__ == "__main__":
    unittest.main()
