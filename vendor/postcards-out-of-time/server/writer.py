"""One trip: choose a place and a year, write, check, paint, find a song, post it. 一趟出门：挑地方、写、查、画、配歌、寄。"""
import json, re, time, xml.etree.ElementTree as ET
from datetime import date
from pathlib import Path

import makers
from makers import Trouble, log
from post import squash

HERE = Path(__file__).resolve().parent
PAPERS = ("byzantine celtic chart deco dunhuang east frost greek herbarium illum ink kraft lacquer modern myth north nouveau papyrus persia sakura song starmap venice victorian wa west").split()
DARK = {"celtic", "deco", "lacquer", "myth", "persia", "starmap"}
WAX = {"shenhong": ["#5e1414", "#9c2b22"], "zhuhong": ["#9e2a1e", "#d0553c"], "jin": ["#8a6a24", "#d8b25e"], "dianqing": ["#1d2a52", "#3e5aa0"],
       "taolv": ["#2d4a34", "#5c8a62"], "zi": ["#3f2350", "#7a4f96"], "mohei": ["#1c1a1a", "#4e4848"]}
TINTS = "xuan washi vellum papyrus writing cold peach sky bamboo lotus apricot".split()
# Ways of ending a letter by explaining it. 把信写成小结的那些话。
TIRED = ["总而言之", "简而言之", "综上所述", "总的来说", "让我明白了", "In conclusion", "All in all", "To sum up", "This journey taught me", "this trip taught me"]


def obj(**p):
    return {"type": "object", "properties": p, "required": list(p), "additionalProperties": False}


def either(x):
    return {"anyOf": [x, {"type": "null"}]}


TEXT, NUM = {"type": "string"}, {"type": "number"}
SCHEMA = obj(
    place=TEXT, year=either({"type": "integer"}), era=TEXT, time=TEXT, geo=either(obj(lat=NUM, lon=NUM)), hint=TEXT,
    body=TEXT, back=TEXT, heart=TEXT, art=TEXT, stamp=TEXT, paper={"type": "string", "enum": TINTS},
    envelope=obj(paper={"type": "string", "enum": PAPERS + ["custom"]}, custom=TEXT, seal={"type": "string", "enum": ["wax", "chop"]},
                 colour={"type": "string", "enum": list(WAX)}, glyph=TEXT, ring=TEXT, mid=TEXT, ring_hint=TEXT, mid_hint=TEXT, to=TEXT,
                 **{"from": TEXT}, vertical={"type": "boolean"}),
    music={"type": "array", "items": TEXT},
    keepsakes={"type": "array", "items": obj(name=TEXT, note=TEXT, svg=TEXT)},
)


def size(s, text):
    return len(re.findall(r"[㐀-鿿豈-﫿]", text)) if s.zh else len(text.split())


def least(s):
    return int(s["LENGTH"] or (3000 if s.zh else 1200))


def brief(s, post, row):
    """Everything the writer is told."""
    zh = s.zh
    guide = (HERE / ("guide.zh.md" if zh else "guide.en.md")).read_text("utf-8").replace("{LENGTH}", str(least(s)))
    about = HERE / "about.md"
    been = post.been()
    parts = [guide, ("# 你是谁、写给谁\n\n" if zh else "# Who you are, and who you write to\n\n") + (about if about.exists() else HERE / "about.example.md").read_text("utf-8")]
    if been:
        parts.append(("# 去过的（同一个地方的同一个年代不再去）\n\n" if zh else "# Where you have been (never the same place in the same year twice)\n\n")
                     + "\n".join(f"- {d['place']} · {d['year'] if d.get('year') is not None else d['era']}" for d in been[:200]))
        parts.append(("# 最近几封的开头（别撞）\n\n" if zh else "# How your last letters began (begin differently)\n\n") + "\n".join("- " + d["body"].split("\n")[0][:60] for d in been[:3]))
    why = {"you": ("收信的人叫你去的", "The reader asked you to go"), "self": ("你自己想去的", "You wanted to go"), "daily": ("每天那一封", "This is the daily letter")}[row["by"]][0 if zh else 1]
    ask = row["ask"] and (f"：「{row['ask']}」" if zh else f": “{row['ask']}”")
    parts.append((f"# 这一趟\n\n今天是 {date.today()}。{why}{ask or '，去哪你挑'}。写吧。" if zh else f"# This trip\n\nToday is {date.today()}. {why}{ask or '; where is up to you'}. Write."))
    return "\n\n".join(parts)


def check(s, post, d):
    """What is still wrong with a draft, as sentences the writer can act on."""
    zh, bad, e = s.zh, [], d.get("envelope") or {}
    say = lambda a, b: bad.append(a if zh else b)
    for k in ("place", "era", "time", "hint", "body", "back", "art", "stamp"):
        if not str(d.get(k) or "").strip():
            say(f"{k} 没写", f"{k} is empty")
    if not e:
        say("envelope 没写", "envelope is missing")
    n = size(s, d.get("body") or "")
    if n < least(s):
        say(f"正文只有 {n} 个字，要 {least(s)} 以上：哪一段还能多看一会儿", f"the letter has {n} words and needs {least(s)}: find the moment worth staying in longer")
    for w in TIRED:
        if w.lower() in (d.get("body") or "").lower() or w.lower() in (d.get("back") or "").lower():
            say(f"用了「{w}」：别总结，换个说法", f"“{w}” explains the letter instead of writing it; say it another way")
    if len(d.get("back") or "") > (120 if zh else 260):
        say("back 太长，明信片小，120 个字以内", "back is too long for a postcard; keep it under 260 characters")
    if len(d.get("hint") or "") > (40 if zh else 90):
        say("hint 太长，一句话就好", "hint is too long; one short line")
    name = squash(re.split(r"[·,，]", d.get("place") or "")[0])
    if name and (name in squash(d.get("hint")) or name in squash(e.get("ring_hint"))):
        say("hint 或 ring_hint 里写了地名：没拆之前只给一点影子", "hint or ring_hint names the place; before the letter is opened there is only a trace")
    y = d.get("year")
    if y is not None and y > date.today().year:
        say("不能去还没到的年份", "the year has not happened yet")
    for b in post.been():
        if squash(b["place"]) == squash(d.get("place")) and (b.get("year") == y and (y is not None or squash(b["era"]) == squash(d.get("era")))):
            say(f"{b['place']} 的这个年代去过了：换个年代，或者换个地方", f"you have been to {b['place']} in that year; choose another year or another place")
            break
    g = d.get("geo")
    if g and not (-90 <= g["lat"] <= 90 and -180 <= g["lon"] <= 180):
        say("geo 不对：lat 在 -90 到 90，lon 在 -180 到 180", "geo is off the globe: lat is -90 to 90, lon is -180 to 180")
    if e:
        if e["paper"] == "custom" and len(e.get("custom") or "") < 20:
            say("envelope.paper 写了 custom：custom 里要写清这张纸画什么", "envelope.paper is custom, so custom must describe the paper")
        if not 1 <= len(e.get("glyph") or "") <= 2:
            say("envelope.glyph 是封口上的一个字", "envelope.glyph is the one character on the seal")
        if not e.get("to") or len(e["to"]) > (5 if e["vertical"] else 24):
            say("envelope.to 要写，竖排的五个字以内", "envelope.to must be there, at most 24 characters (5 when vertical)")
        for k, m in (("ring", 22), ("ring_hint", 22), ("mid", 8), ("mid_hint", 8)):
            if len(e.get(k) or "") > m:
                say(f"envelope.{k} 太长，{m} 个字以内", f"envelope.{k} is too long for a postmark; at most {m} characters")
    return bad


SHAPES = {"svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "defs", "linearGradient", "radialGradient", "stop", "clipPath"}
LOOKS = set("viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray "
            "opacity transform id offset stop-color stop-opacity gradientUnits gradientTransform clip-path".split())


def clean_svg(text):
    """A drawing made by a model is shown inside a web view, so only shapes and colours get through."""
    if len(text) > 12000 or "<!" in text:
        return ""
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        return ""
    short = lambda t: t.rsplit("}", 1)[-1]
    if short(root.tag) != "svg":
        return ""

    def keep(x):
        x.tag, x.text, x.tail = short(x.tag), None, None
        for k in list(x.attrib):
            v = x.attrib[k]
            if k not in LOOKS or ("url(" in v and not re.fullmatch(r"url\(#[\w-]+\)", v.strip())):
                del x.attrib[k]
        for c in list(x):
            keep(c) if short(c.tag) in SHAPES else x.remove(c)
    keep(root)
    root.set("xmlns", "http://www.w3.org/2000/svg")
    root.attrib.setdefault("viewBox", "0 0 200 200")
    return ET.tostring(root, encoding="unicode")


def letter(d):
    """The draft as the letter that is kept."""
    e, (c1, c2) = d["envelope"], WAX[d["envelope"]["colour"]]
    things = [{"name": k["name"], "note": k["note"], "svg": clean_svg(k["svg"])} for k in d.get("keepsakes") or []]
    return {
        **{k: d[k].strip() for k in ("place", "era", "time", "hint", "body", "back", "heart")}, "year": d["year"],
        "geo": [round(d["geo"]["lat"], 3), round(d["geo"]["lon"], 3)] if d.get("geo") else None, "letter": d["paper"],
        "enclosures": [t for t in things if t["svg"]][:3], "song": "", "songTitle": "", "songFile": "", "draft": d,
        "env": {"paper": "west" if e["paper"] == "custom" else e["paper"], "dark": e["paper"] in DARK, "seal": e["seal"], "sealName": e["colour"], "sealGlyph": e["glyph"],
                "sealColor": [c1, c2], "ring": e["ring"], "mid": e["mid"], "hint": [e["ring_hint"], e["mid_hint"]], "to": e["to"], "from": e["from"], "vertical": e["vertical"], "custom": ""},
    }


def wanted(post, i, d):
    """Pictures this letter still lacks."""
    f, e = post.folder(i), d["draft"]["envelope"]
    need = [("art", d["draft"]["art"]), ("stamp", d["draft"]["stamp"])] + ([("paper", e["custom"])] if e["paper"] == "custom" else [])
    return [(k, w) for k, w in need if not (f / {"art": "art.jpg", "stamp": "stamp.jpg", "paper": "paper.webp"}[k]).exists()]


def paint(s, post, i, which, words):
    """One picture of one letter: art, stamp or paper."""
    makers.image()                                         # complain before paying for a picture 没装就先说，别画完才说
    f = post.folder(i)
    raw = makers.picture(s, makers.PAPER.format(words) if which == "paper" else words.rstrip("。. ") + "." + makers.TAIL, "2:3" if which == "stamp" else "3:2")
    if which == "art":
        makers.cut(raw, 3, 2, (f / "art.jpg", 1800), (f / "art_s.jpg", 600))
    elif which == "stamp":
        makers.cut(raw, 2, 3, (f / "stamp.jpg", 480), (f / "stamp_s.jpg", 320))
    else:
        light = makers.cut(raw, 8, 5, (f / "paper.webp", 1200))
        d = post.row(i)["data"]
        d["env"].update(custom=f"{i}/paper.webp", dark=light < 118)      # dark paper gets light ink
        post.save(i, data=d)


def paint_all(s, post, i):
    """Paints whatever is missing. A letter is never held back for a picture. 图没画成，信照样寄。"""
    if s["PICTURES"] == "off":
        return
    for which, words in wanted(post, i, post.row(i)["data"]):
        try:
            paint(s, post, i, which, words)
        except Trouble as e:
            log(f"[{which}]", e)


def accept(s, post, i, draft):
    """A finished draft becomes a posted letter."""
    d = letter(draft)
    if s["PICTURES"] == "off":
        d["env"]["custom"] = ""
    try:
        got = makers.song(s, draft.get("music") or [], f"{draft['place']}, {draft['year'] or draft['era']}. {draft['time']}. {draft['back']}", post.folder(i))
        if got:
            d["songFile"], d["songTitle"] = got
    except Trouble as e:
        log("[song]", e)
    post.send(i, d)
    paint_all(s, post, i)


def go(s, post, row):
    """Write one letter from start to post box. Raises Trouble when it cannot be written."""
    t = time.time()
    w = makers.Writer(s, SCHEMA)
    draft = w.ask(brief(s, post, row))
    for _ in range(3):
        bad = check(s, post, draft)
        if not bad:
            break
        log("[letter] asked for changes:", len(bad))
        draft = w.ask(("还要改这几处，别的不动，整份再给我一遍：\n- " if s.zh else "Please change only these and give me the whole draft again:\n- ") + "\n- ".join(bad))
    else:
        if check(s, post, draft):
            raise Trouble("the draft still fails after three rounds: " + "; ".join(check(s, post, draft))[:400])
    accept(s, post, row["id"], draft)
    log(f"[letter] posted after {time.time() - t:.0f} s")        # where to stays a secret 去了哪不打印
