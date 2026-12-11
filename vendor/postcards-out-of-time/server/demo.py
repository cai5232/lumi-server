"""The demo mailbox, with the same methods as Post. 示例信箱。"""
import json, time
from pathlib import Path

BOX = Path(__file__).resolve().parent.parent / "Examples" / "Demo" / "Mailbox"


class Demo:
    """Reads Examples/Demo/Mailbox. Opened letters are forgotten when the server stops."""

    def __init__(self, zh):
        self.data, self.opened = json.loads((BOX / ("mailbox.zh.json" if zh else "mailbox.json")).read_text("utf-8")), set()
        self.shift = int(time.time() * 1000) - self.data["now"]          # keep the dates fresh

    def moved(self, l):
        return {**l, "sent": l["sent"] + self.shift, "arrive": l["arrive"] + self.shift}

    def box(self):
        letters = []
        for l in map(self.moved, self.data["letters"]):
            if l["state"] == "arrived" and l["id"] in self.opened:
                f = self.data["full"][l["id"]]
                l.update({k: f[k] for k in ("art", "place", "era", "time", "year") if f.get(k) is not None}, state="opened", env=f["env"])
            letters.append(l)
        shut = {l["id"] for l in letters if l["state"] != "opened"}
        return {"letters": letters, "foot": [f for f in self.data["foot"] if f["id"] not in shut]}

    def full(self, i):
        ok = any(l["id"] == i and l["state"] == "opened" for l in self.box()["letters"])
        return self.moved(self.data["full"][i]) if ok else None

    def open(self, i):
        first = i in self.data["full"] and self.full(i) is None
        if first:
            self.opened.add(i)
        return self.full(i), first

    def asset(self, rel):
        f = (BOX / rel).resolve()
        for l in self.box()["letters"]:                                  # a sealed letter keeps its picture and its song
            d = self.data["full"].get(l["id"])
            if d and l["state"] != "opened" and rel != d["stamp"] and rel in (d["art"], d["art"].replace(".jpg", "_s.jpg"), d.get("song")):
                return None
        return f if BOX in f.parents and f.is_file() and f.suffix != ".json" else None
