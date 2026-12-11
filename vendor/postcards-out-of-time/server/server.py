#!/usr/bin/env python3
"""A mailbox somebody writes to. 有人会往里寄信的信箱。

    python3 server/server.py --demo          the demo letters (--zh 中文)
    python3 server/server.py                 your own mailbox, settings in server/settings.env
    python3 server/server.py go "长安，上元夜"   send the traveller somewhere, or nowhere in particular

Open http://localhost:8787 for the web version. The app uses the same address.

Postcards Out of Time · https://github.com/lokilily/postcards-out-of-time · CC BY-NC 4.0: credit required, no commercial use 要署名，不能商用
"""
import argparse, hmac, http.cookies, json, mimetypes, random, re, shlex, sys, threading, time, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import chat, makers, writer
from demo import Demo
from makers import Trouble, log
from post import Post, hhmm
from settings import Settings

ROOT = Path(__file__).resolve().parent.parent
WEB, ART = ROOT / "web", ROOT / "Sources" / "PostcardsOutOfTime" / "Resources"


# ---------------------------------------------------------------- telling people 通知

def tell(s, url, cmd, title, body, data):
    """Fires a web address, a command, or both. Never raises."""
    try:
        if s[url]:
            if "{title}" in s[url] or "{body}" in s[url]:
                makers.fetch(s[url].replace("{title}", urllib.parse.quote(title, safe="")).replace("{body}", urllib.parse.quote(body, safe="")), timeout=20)
            else:
                makers.fetch(s[url], {"title": title, "body": body, **data}, timeout=60)
        if s[cmd]:
            makers.run(s[cmd], json.dumps({"title": title, "body": body, **data}, ensure_ascii=False), title=title, body=body)
    except Trouble as e:
        log(f"[{url.split('_')[0].lower()}]", e)


def arrived(s, r):
    tell(s, "NOTIFY_URL", "NOTIFY_COMMAND", "有你一封信" if s.zh else "A letter for you", r["data"].get("hint") or "", {"id": r["id"]})


def opened(s, d):
    tell(s, "OPENED_URL", "OPENED_COMMAND", "信拆开了" if s.zh else "They opened your letter", d["place"], {"letter": d, "prompt": chat.opened(s, d)})


# ---------------------------------------------------------------- the clock 到点做事

class Clock:
    """Leaving, writing, arriving. One letter is written at a time; a restart picks up where it stopped."""

    def __init__(self, s, post):
        self.s, self.post, self.busy = s, post, threading.Lock()
        for work, every in ((self.leave, 20), (self.write, 3), (self.ring, 15), (self.repaint, 600)):
            threading.Thread(target=self.loop, args=(work, every), daemon=True).start()

    def loop(self, work, every):
        while True:
            try:
                work()
            except Exception as e:                         # the clock must not stop; say what happened
                log(f"[{work.__name__}] {type(e).__name__}: {e}")
            time.sleep(every)

    def leave(self):
        p, now = self.post, time.time()
        d = p.daily(now)
        if d and now >= d[1] and p.get("daily") != d[0]:
            p.put("daily", d[0])                           # once a day, also when it fails
            p.depart("daily", arrive=d[2])
        m = re.fullmatch(r"(\d+)-(\d+)", self.s["WANDER"])
        if m:
            at = float(p.get("wander", "0"))
            if at and now >= at and not p.rows("status='writing' OR (status='sent' AND arrive>?)", (now,)):
                p.depart("self")
                at = 0
            if not at:
                p.put("wander", now + random.uniform(float(m[1]), float(m[2])) * 86400)

    def write(self):
        for r in self.post.rows("status='writing' ORDER BY created"):
            if r["tries"] >= 2:                            # cut off twice: this trip did not happen
                self.post.save(r["id"], status="lost")
                continue
            self.post.save(r["id"], tries=r["tries"] + 1)
            try:
                with self.busy:
                    writer.go(self.s, self.post, r)
            except Trouble as e:
                log("[letter] not written:", e)
                self.post.save(r["id"], status="lost")
                self.post.put("lost", f"{hhmm(time.time())} {e}")

    def ring(self):
        if not self.post.quiet():
            for r in self.post.due():
                self.post.save(r["id"], notified=time.time())
                arrived(self.s, r)

    def repaint(self):
        """Pictures that failed are tried again, three times at most."""
        if self.s["PICTURES"] == "off" or not self.busy.acquire(blocking=False):
            return
        try:
            for r in self.post.rows("status='sent' AND redraws<3 AND sent<?", (time.time() - 300,)):
                if writer.wanted(self.post, r["id"], r["data"]):
                    self.post.save(r["id"], redraws=r["redraws"] + 1)
                    writer.paint_all(self.s, self.post, r["id"])
        finally:
            self.busy.release()


# ---------------------------------------------------------------- HTTP

SKY = {"at": 0, "now": None}


def weather(s):
    if not s["WEATHER"]:
        return None
    if time.time() - SKY["at"] > 900:
        SKY["at"] = time.time()
        try:
            lat, lon = (float(x) for x in s["WEATHER"].split(","))
            c = json.loads(makers.fetch(f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=weather_code,cloud_cover", timeout=15))["current"]
            SKY["now"] = {"code": c["weather_code"], "cloud": c["cloud_cover"]}
        except (Trouble, ValueError, KeyError) as e:
            log("[weather]", e)
    return SKY["now"]


class Handler(BaseHTTPRequestHandler):
    s = post = None
    live = True                                            # False for the demo

    def send(self, body, code=200, kind="application/json; charset=utf-8", head=()):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        if self.s["ALLOW_ORIGIN"]:
            self.send_header("Access-Control-Allow-Origin", self.s["ALLOW_ORIGIN"])
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
            self.send_header("Vary", "Origin")
        for k, v in head:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def file(self, f):
        """Whole files, or the piece a player asks for."""
        b, kind = f.read_bytes(), mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        m = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or "")
        if m and int(m[1]) < len(b):
            a, z = int(m[1]), min(int(m[2] or len(b) - 1), len(b) - 1)
            return self.send(b[a : z + 1], 206, kind, [("Content-Range", f"bytes {a}-{z}/{len(b)}"), ("Accept-Ranges", "bytes")])
        self.send(b, 200, kind, [("Accept-Ranges", "bytes"), ("Cache-Control", "no-cache")])

    def allowed(self):
        """The right token, and no other website acting through the reader's browser."""
        o = self.headers.get("Origin")
        if o and urllib.parse.urlparse(o).netloc != self.headers.get("Host") and o != self.s["ALLOW_ORIGIN"]:
            self.send({"error": "this site is not in ALLOW_ORIGIN"}, 403)
            return False
        if not self.s["TOKEN"]:
            return True
        c = http.cookies.SimpleCookie(self.headers.get("Cookie") or "").get("mailbox")
        got = (self.headers.get("Authorization") or "").removeprefix("Bearer ") or (c.value if c else "") or self.query.get("token", "")
        if hmac.compare_digest(got.encode(), self.s["TOKEN"].encode()):
            return True
        self.send({"error": "token"}, 401)
        return False

    def route(self):
        u = urllib.parse.urlparse(self.path)
        self.query = dict(urllib.parse.parse_qsl(u.query))
        return [urllib.parse.unquote(x) for x in u.path.strip("/").split("/")]

    def do_OPTIONS(self):
        self.send(b"", 204)

    def do_GET(self):
        p = self.route()
        if not self.allowed():
            return
        if p == [""]:
            head = [("Set-Cookie", f"mailbox={self.s['TOKEN']}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000")] if self.query.get("token") and self.s["TOKEN"] else []
            return self.send((WEB / "index.html").read_bytes().replace(b"{LANG}", b"zh" if self.s.zh else b"en"), 200, "text/html; charset=utf-8", head)
        if p == ["box"]:
            return self.send(self.post.box())
        if len(p) == 2 and p[0] == "letters":
            d = self.post.full(p[1])
            return self.send(d) if d else self.send({"error": "sealed"}, 404)
        if p[0] == "assets":
            f = self.post.asset("/".join(p[1:]))
            if f:
                return self.file(f)
        if p == ["weather"]:
            w = weather(self.s) if self.live else {"code": 0, "cloud": 10}
            return self.send(w) if w else self.send({}, 404)
        if p == ["chat", "note"] and self.live:
            return self.send({"note": chat.note(self.s, self.post)})
        for top, where in (("web", WEB), ("envelopes", ART / "Envelopes"), ("land.json", ART)):
            if p[0] == top:
                f = (where / ("land.json" if top == "land.json" else "/".join(p[1:]))).resolve()
                if where in f.parents and f.is_file():
                    return self.file(f)
        self.send({"error": "not found"}, 404)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n > 2_000_000:
            raise ValueError("too long")
        d = json.loads(self.rfile.read(n) or b"{}")
        if not isinstance(d, dict):
            raise ValueError("expected an object")
        return d

    def do_POST(self):
        p = self.route()
        if not self.allowed():
            return
        s, post = self.s, self.post
        if len(p) == 3 and p[0] == "letters" and p[2] == "open":
            d, first = post.open(p[1])
            if first and self.live:
                threading.Thread(target=opened, args=(s, d), daemon=True).start()
            return self.send(d) if d else self.send({"error": "not here yet"}, 404)
        if not self.live:
            return self.send({"error": "the demo only opens letters"}, 404)
        try:
            d = self.body()
        except ValueError as e:
            return self.send({"error": str(e)}, 400)
        if p == ["depart"]:                                # go, somewhere or anywhere 叫他去
            return self.send({"id": post.depart("you", str(d.get("ask") or ""))}, 202)
        if p == ["letters"]:                               # your own companion wrote it 你的 AI 自己写好了，直接寄
            try:
                bad = writer.check(s, post, d)
            except (KeyError, TypeError, AttributeError) as e:
                bad = [f"the draft does not match the schema ({type(e).__name__}: {e})"]
            if bad:
                return self.send({"errors": bad}, 422)
            i = post.depart("self")
            post.save(i, status="posting")
            threading.Thread(target=writer.accept, args=(s, post, i, d), daemon=True).start()
            return self.send({"id": i}, 202)
        if p == ["letters", "schema"]:
            return self.send(writer.SCHEMA)
        if len(p) == 3 and p[0] == "letters" and p[2] == "deliver":
            return self.send({"delivered": post.deliver_now(p[1])})
        if len(p) == 3 and p[0] == "letters" and p[2] == "redraw":
            r = post.row(p[1])
            if not r or r["status"] != "sent" or d.get("which") not in ("art", "stamp", "paper") or not d.get("prompt"):
                return self.send({"error": 'needs {"which": "art|stamp|paper", "prompt": "…"}'}, 400)
            try:
                writer.paint(s, post, p[1], d["which"], str(d["prompt"]))
                return self.send({"ok": True})
            except Trouble as e:
                return self.send({"error": str(e)}, 502)
        if p == ["chat", "reply"]:
            return self.send(chat.reply(s, post, str(d.get("text") or ""), str(d.get("user") or "")))
        self.send({"error": "not found"}, 404)

    def log_message(self, *a):
        pass


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("go", nargs="*", metavar='go "where"')
    a.add_argument("--demo", action="store_true")
    a.add_argument("--zh", action="store_true", help="demo letters in Chinese")
    a.add_argument("--port")
    a = a.parse_args()
    s = Settings(**({"LANGUAGE": "zh" if a.zh else "en", "TOKEN": "", "HOST": "127.0.0.1"} if a.demo else {}), **({"PORT": a.port} if a.port else {}))
    post = Demo(a.zh) if a.demo else Post(s["DATA"] or Path(__file__).resolve().parent / "data", s)
    if a.go:
        if a.go[0] != "go" or a.demo:
            raise SystemExit('python3 server/server.py go "where, when"')
        post.depart("you", " ".join(a.go[1:]))
        return print("他出发了。服务开着就会去写。" if s.zh else "Gone. The letter is written while the server runs.")
    if s["HOST"] not in ("127.0.0.1", "localhost", "::1") and not s["TOKEN"]:
        raise SystemExit("HOST is open to the network: set a TOKEN first. 开给别的设备之前，先在 settings.env 里写 TOKEN。")
    Handler.s, Handler.post, Handler.live = s, post, not a.demo
    server = ThreadingHTTPServer((s["HOST"], int(s["PORT"])), Handler)
    if not a.demo:
        with post.db() as c:
            c.execute("UPDATE letters SET status='lost' WHERE status='posting'")
        s.seconds("DELAY")
        Clock(s, post)
    print(f"http://localhost:{s['PORT']}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
