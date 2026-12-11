"""The post office: what is being written, on the way, waiting, opened. 邮局：哪封在写、在路上、到了没拆、拆过了。

One SQLite file and one folder per letter. Nothing here talks to a model.
"""
import contextlib, json, os, re, secrets, sqlite3, time
from datetime import datetime, timedelta
from pathlib import Path


def ms(t):
    return int(t * 1000)


def hhmm(t):
    return datetime.fromtimestamp(t).strftime("%H:%M")


def squash(s):
    return re.sub(r"[\W_]+", "", str(s or "")).lower()


class Post:
    def __init__(self, root, settings):
        self.root, self.set = Path(root), settings
        (self.root / "letters").mkdir(parents=True, exist_ok=True)
        with self.db() as c:
            c.execute("""CREATE TABLE IF NOT EXISTS letters (
                id TEXT PRIMARY KEY, created REAL, by TEXT, ask TEXT DEFAULT '', status TEXT, tries INTEGER DEFAULT 0,
                sent REAL DEFAULT 0, arrive REAL DEFAULT 0, notified REAL DEFAULT 0, opened REAL DEFAULT 0,
                told INTEGER DEFAULT 0, redraws INTEGER DEFAULT 0, data TEXT DEFAULT '{}')""")
            c.execute("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)")

    @contextlib.contextmanager
    def db(self):
        c = sqlite3.connect(self.root / "mailbox.db", timeout=20)
        c.row_factory = sqlite3.Row
        try:
            with c:
                yield c
        finally:
            c.close()

    # ---- rows

    def rows(self, where="1", args=()):
        with self.db() as c:
            return [dict(r, data=json.loads(r["data"])) for r in c.execute(f"SELECT * FROM letters WHERE {where}", args).fetchall()]

    def row(self, i):
        return next(iter(self.rows("id=?", (i,))), None)

    def save(self, i, **cols):
        if "data" in cols:
            cols["data"] = json.dumps(cols["data"], ensure_ascii=False)
        with self.db() as c:
            c.execute(f"UPDATE letters SET {', '.join(k + '=?' for k in cols)} WHERE id=?", (*cols.values(), i))

    def get(self, k, default=""):
        with self.db() as c:
            r = c.execute("SELECT v FROM kv WHERE k=?", (k,)).fetchone()
        return r["v"] if r else default

    def put(self, k, v):
        with self.db() as c:
            c.execute("INSERT INTO kv VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, str(v)))

    def folder(self, i):
        d = self.root / "letters" / i
        d.mkdir(parents=True, exist_ok=True)
        return d

    # ---- leaving and sending 出发、寄出

    def depart(self, by, ask="", arrive=0):
        """Somebody leaves. by: you (asked to) / self (wanted to) / daily. The writer picks the row up from here."""
        i = "l" + secrets.token_hex(6)
        with self.db() as c:
            c.execute("INSERT INTO letters (id, created, by, ask, status, arrive) VALUES (?,?,?,?,'writing',?)", (i, time.time(), by, ask.strip(), arrive))
        return i

    def send(self, i, letter):
        """The letter goes into the post. It arrives DELAY later, or at the hour fixed for the daily one."""
        r, now = self.row(i), time.time()
        fixed = r["arrive"] if r["by"] == "daily" else 0
        self.save(i, status="sent", sent=now, arrive=max(fixed, now) if fixed else now + self.set.seconds("DELAY"), data=letter)

    def deliver_now(self, i=None):
        """Letters on the way arrive at once. 提前到。"""
        now, out = time.time(), []
        for r in self.rows("status='sent' AND arrive>?" + (" AND id=?" if i else ""), (now, i) if i else (now,)):
            self.save(r["id"], arrive=now)
            out.append(r["id"])
        return out

    def due(self):
        return self.rows("status='sent' AND notified=0 AND arrive<=?", (time.time(),))

    # ---- what the app sees

    def state(self, r):
        if r["status"] == "writing":
            return "writing"
        return "transit" if r["arrive"] > time.time() else "opened" if r["opened"] else "arrived"

    def envelope(self, r):
        e = dict(r["data"]["env"])
        hint = e.pop("hint", None)
        if not r["opened"] and hint:                       # sealed: the postmark gives only a trace 没拆时邮戳只露一点
            e.update(ring=hint[0], mid=hint[1])
        return e

    def box(self):
        letters, foot = [], []
        for r in self.rows("status IN ('writing','sent') ORDER BY created DESC"):
            d, s = r["data"], self.state(r)
            l = {"id": r["id"], "state": s, "sent": ms(r["sent"] or r["created"]), "arrive": ms(r["arrive"] or time.time() + self.set.seconds("DELAY"))}
            if d.get("hint"):
                l["hint"] = d["hint"]
            if s in ("arrived", "opened"):
                l.update(env=self.envelope(r), stamp=self.path(r, "stamp_s.jpg"))
            if s == "opened":
                l.update(art=self.path(r, "art_s.jpg"), place=d["place"], era=d["era"], time=d["time"])
                f = {"id": r["id"], "place": d["place"], "era": d["era"], "time": d["time"], "us": []}
                if d.get("year") is not None:
                    l["year"] = f["year"] = d["year"]
                if d.get("geo"):
                    f["geo"] = d["geo"]
                foot.append(f)
            letters.append({k: v for k, v in l.items() if v not in (None, "")})
        return {"letters": letters, "foot": foot[::-1]}

    def path(self, r, name):
        return f"{r['id']}/{name}" if (self.root / "letters" / r["id"] / name).exists() else ""

    def full(self, i):
        """One letter in full. None while it is sealed. 没拆的不给。"""
        r = self.row(i)
        if not r or r["status"] != "sent" or not r["opened"]:
            return None
        d = {k: v for k, v in r["data"].items() if k not in ("draft", "hint") and v is not None}
        return {**d, "id": i, "env": self.envelope(r), "sent": ms(r["sent"]), "arrive": ms(r["arrive"]),
                "art": self.path(r, "art.jpg"), "stamp": self.path(r, "stamp.jpg"), "song": self.path(r, d.get("songFile") or "-")}

    def open(self, i):
        """Returns (letter, first time?)."""
        r = self.row(i)
        if not r or r["status"] != "sent" or r["arrive"] > time.time():
            return None, False
        first = not r["opened"]
        if first:
            self.save(i, opened=time.time(), notified=r["notified"] or time.time())
        return self.full(i), first

    def asset(self, rel):
        """A file of a letter, unless it would give a sealed one away."""
        i, _, name = rel.partition("/")
        f = (self.root / "letters" / i / name).resolve()
        if not re.fullmatch(r"l[0-9a-f]{12}", i) or f.parent != (self.root / "letters" / i).resolve() or not f.is_file():
            return None
        r = self.row(i)
        sealed = not r or not r["opened"]
        ok = name in ("stamp.jpg", "stamp_s.jpg", "paper.webp") if sealed else not name.endswith(".json")
        return f if ok and r and r["status"] == "sent" and r["arrive"] <= time.time() else None

    # ---- what the traveller remembers 去过哪

    def been(self):
        return [r["data"] for r in self.rows("status='sent' ORDER BY sent DESC")]

    # ---- the clock 什么时候出发

    def daily(self, now=None):
        """(name of this trip, when to leave, when it arrives), or None when there is no daily letter."""
        at = self.set["DAILY_AT"]
        if not re.fullmatch(r"\d{1,2}:\d\d", at):
            return None
        now = now or time.time()
        h, m = map(int, at.split(":"))
        a = datetime.fromtimestamp(now).replace(hour=h % 24, minute=m, second=0, microsecond=0)
        if a.timestamp() <= now:
            a += timedelta(days=1)
        return a.strftime("%Y-%m-%d %H:%M"), a.timestamp() - self.set.seconds("DELAY"), a.timestamp()

    def quiet(self, now=None):
        """Nobody is woken during QUIET; the bell waits until it is over."""
        m = re.fullmatch(r"(\d{1,2}):(\d\d)-(\d{1,2}):(\d\d)", self.set["QUIET"])
        if not m:
            return False
        a, b = int(m[1]) * 60 + int(m[2]), int(m[3]) * 60 + int(m[4])
        t = datetime.fromtimestamp(now or time.time())
        t = t.hour * 60 + t.minute
        return a <= t < b if a <= b else t >= a or t < b
