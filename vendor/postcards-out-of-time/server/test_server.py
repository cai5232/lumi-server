"""python3 server/test_server.py: a whole trip with a pretend writer and painter. No keys, no network. 不要钥匙、不联网。"""
import json, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import chat, makers, writer
import server as srv
from demo import Demo
from post import Post
from settings import Settings

DRAFT = {
    "place": "Haworth, the moor", "year": 1847, "era": "November", "time": "Dusk, wind", "geo": {"lat": 53.83, "lon": -1.95}, "hint": "Gone north, a long time ago",
    "body": "The wind had been at the door all day. " * 5, "back": "The door would not stay shut.", "heart": "", "art": "a moor at dusk", "stamp": "one lantern", "paper": "writing",
    "envelope": {"paper": "custom", "custom": "birch bark pressed flat, silver white", "seal": "wax", "colour": "jin", "glyph": "H", "ring": "HAWORTH", "mid": "1847",
                 "ring_hint": "…ORTH", "mid_hint": "18", "to": "For you", "from": "The Traveller", "vertical": False},
    "music": ["Chopin nocturne"],
    "keepsakes": [{"name": "Heather", "note": "From the path", "svg": "<svg viewBox='0 0 200 200' onload='x()'><script>alert(1)</script><path d='M0 0L9 9' stroke='#a6c' style='fill:url(http://x)'/><image href='http://x/y.png'/></svg>"}],
}
FAKE_WRITER = "import sys,json,pathlib\np=pathlib.Path(sys.argv[1]); n=int(p.read_text() or 0) if p.exists() else 0; p.write_text(str(n+1)); sys.stdin.read()\nd=json.load(open(sys.argv[2]))\nif n==0: d['hint']='Off to Haworth'\nprint('Here it is:\\n'+json.dumps(d))"
FAKE_PAINTER = "import sys\nfrom PIL import Image\nw,h=(1536,1024) if sys.argv[2]=='3:2' else (1024,1536)\nImage.new('RGB',(w,h),(30,30,60)).save(sys.argv[1])"


def until(f, t=15):
    end = time.time() + t
    while time.time() < end:
        if f():
            return True
        time.sleep(0.05)
    return False


class Trip(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = Path(self.tmp.name)
        for n, x in (("w.py", FAKE_WRITER), ("p.py", FAKE_PAINTER), ("d.json", json.dumps(DRAFT)), ("n.py", "import sys,json\nopen(sys.argv[1],'a').write(sys.stdin.read()+'\\n')")):
            (t / n).write_text(x)
        py = sys.executable
        self.t, self.s = t, Settings(file=t / "none", LANGUAGE="en", LENGTH="20", DELAY="1h", MUSIC="off", WRITER="command", WRITER_COMMAND=f"'{py}' '{t}/w.py' '{t}/count' '{t}/d.json'",
                                     PICTURES="command", IMAGE_COMMAND=f"'{py}' '{t}/p.py' {{out}} {{shape}}", NOTIFY_COMMAND=f"'{py}' '{t}/n.py' '{t}/rang'", OPENED_COMMAND=f"'{py}' '{t}/n.py' '{t}/told'")
        self.post = Post(t / "data", self.s)

    def tearDown(self):
        self.tmp.cleanup()

    def serve(self, post=None, live=True, **over):
        self.s.update(over)
        H = type("H", (srv.Handler,), {"s": self.s, "post": post or self.post, "live": live})
        h = ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=h.serve_forever, daemon=True).start()
        self.addCleanup(h.server_close)
        self.addCleanup(h.shutdown)
        self.port = h.server_port

    def call(self, path, body=None, post=False, **head):
        q = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", json.dumps(body).encode() if body is not None else (b"" if post else None), {k.replace("_", "-"): v for k, v in head.items()})
        try:
            with urllib.request.urlopen(q, timeout=10) as r:
                b = r.read()
                return r.status, json.loads(b) if "json" in r.headers["Content-Type"] else b
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")

    def test_whole_trip(self):
        self.serve()
        clock = srv.Clock.__new__(srv.Clock)
        clock.s, clock.post, clock.busy = self.s, self.post, threading.Lock()
        code, d = self.call("/depart", {"ask": "the moors"})
        i = d["id"]
        self.assertEqual((code, self.call("/box")[1]["letters"][0]["state"]), (202, "writing"))
        clock.write()
        self.assertEqual((self.t / "count").read_text(), "2")                    # the first draft named the place in its hint and came back
        l = self.call("/box")[1]["letters"][0]
        self.assertEqual((l["state"], "place" in l, "env" in l), ("transit", False, False))
        self.assertEqual(self.call(f"/assets/{i}/stamp.jpg")[0], 404)             # on the way: nothing
        self.assertEqual(self.call(f"/letters/{i}/open", post=True)[0], 404)
        clock.ring()
        self.assertFalse((self.t / "rang").exists())
        self.assertIn("on its way", chat.note(self.s, self.post))
        self.assertNotIn("Haworth", chat.note(self.s, self.post))

        r = chat.reply(self.s, self.post, "Fine, have it.\n[[deliver now]]\n")
        self.assertEqual((r["text"], r["did"]), ("Fine, have it.", [{"delivered": [i]}]))
        clock.ring(), clock.ring()
        self.assertEqual(len((self.t / "rang").read_text().splitlines()), 1)      # the bell rings once
        l = self.call("/box")[1]["letters"][0]
        self.assertEqual((l["state"], l["env"]["ring"], "place" in l, self.call("/box")[1]["foot"]), ("arrived", "…ORTH", False, []))
        self.assertTrue(l["env"]["dark"] and l["env"]["custom"])                  # the painted paper is dark, so the ink is light
        self.assertEqual([self.call(f"/assets/{i}/{n}")[0] for n in ("stamp.jpg", "paper.webp", "art.jpg", "art_s.jpg", "song.json", "../../mailbox.db")], [200, 200, 404, 404, 404, 404])
        self.assertEqual(self.call(f"/letters/{i}")[0], 404)

        code, d = self.call(f"/letters/{i}/open", post=True)
        self.assertEqual((code, d["place"], d["env"]["ring"], d["geo"]), (200, DRAFT["place"], "HAWORTH", [53.83, -1.95]))
        self.assertNotIn("draft", d)
        svg = d["enclosures"][0]["svg"]
        self.assertFalse([x for x in ("script", "onload", "style", "http://x", "image") if x in svg], svg)
        self.assertTrue(until(lambda: (self.t / "told").exists()))
        self.call(f"/letters/{i}/open", post=True)
        time.sleep(0.3)
        told = (self.t / "told").read_text().splitlines()
        self.assertEqual((len(told), "Haworth" in json.loads(told[0])["prompt"]), (1, True))
        self.assertEqual(self.call(f"/assets/{i}/art.jpg")[0], 200)
        self.assertIn("The wind had been", chat.note(self.s, self.post))
        chat.reply(self.s, self.post, "You read it.")
        self.assertNotIn("The wind had been", chat.note(self.s, self.post))
        self.assertTrue(any("you have been to" in x for x in writer.check(self.s, self.post, DRAFT)))

    def test_marks(self):
        r = chat.reply(self.s, self.post, "好，我去。\n[[出发:长安 上元夜]]\n等我。\n[[自己出发]]")
        self.assertEqual(r["text"], "好，我去。\n等我。")
        rows = self.post.rows()
        self.assertEqual([(x["by"], x["ask"]) for x in rows], [("you", "长安 上元夜")])
        self.assertEqual(chat.reply(self.s, self.post, "the word [[go home]] stays")["text"], "the word [[go home]] stays")

    def test_your_own_ai_posts(self):
        self.serve()
        code, d = self.call("/letters", {**DRAFT, "year": 2999})
        self.assertEqual((code, d["errors"]), (422, ["the year has not happened yet"]))
        self.assertEqual(self.call("/letters", {"place": "x"})[0], 422)
        self.assertEqual(self.call("/letters", DRAFT)[0], 202)
        self.assertTrue(until(lambda: [r for r in self.post.rows("status='sent'") if not writer.wanted(self.post, r["id"], r["data"])]))

    def test_daily_and_quiet(self):
        self.s.update(DAILY_AT="00:00", DELAY="6h", QUIET="23:00-08:00")
        at = lambda h, m=0: time.mktime((2026, 5, 4, h, m, 0, 0, 0, -1))
        name, leave, arrive = self.post.daily(at(12))
        self.assertEqual((name, leave, arrive), ("2026-05-05 00:00", at(18), at(24)))
        self.assertEqual([self.post.quiet(at(h)) for h in (22, 23, 3, 8)], [False, True, True, False])
        i = self.post.depart("daily", arrive=time.time() + 5000)
        want = self.post.row(i)["arrive"]
        self.post.send(i, writer.letter(DRAFT))
        self.assertEqual(self.post.row(i)["arrive"], want)

    def test_restart(self):
        clock = srv.Clock.__new__(srv.Clock)
        clock.s, clock.post, clock.busy = self.s, self.post, threading.Lock()
        i = self.post.depart("self")
        self.post.save(i, tries=1)                                               # cut off once: written again
        clock.write()
        self.assertEqual(self.post.row(i)["status"], "sent")
        j = self.post.depart("self")
        self.post.save(j, tries=2)
        clock.write()
        self.assertEqual(self.post.row(j)["status"], "lost")

    def test_who_may_call(self):
        self.serve(TOKEN="s3cret")
        self.assertEqual([self.call("/box")[0], self.call("/box", Authorization="Bearer s3cret")[0], self.call("/box", Cookie="mailbox=s3cret")[0]], [401, 200, 200])
        self.serve(TOKEN="")
        self.assertEqual(self.call("/depart", {}, Origin="https://elsewhere.example")[0], 403)
        self.assertEqual(self.call("/web/../server/settings.py")[0], 404)

    def test_demo(self):
        self.serve(Demo(False), live=False)
        box = self.call("/box")[1]
        i = next(l["id"] for l in box["letters"] if l["state"] == "arrived")
        d = Demo(False).data["full"][i]
        self.assertEqual([self.call(f"/letters/{i}")[0], self.call("/assets/" + d["art"])[0], self.call("/assets/" + d["stamp"])[0], self.call("/assets/mailbox.json")[0]], [404, 404, 200, 404])
        self.assertEqual((self.call(f"/letters/{i}/open", post=True)[0], self.call("/assets/" + d["art"])[0]), (200, 200))


if __name__ == "__main__":
    unittest.main()
