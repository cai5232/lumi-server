"""Who writes, who paints, where the song comes from. 写信、画图、配歌各自能换。

Every maker can be a program of yours. Words go in on stdin, the result comes back on stdout or in the file {out}.
"""
import base64, io, json, os, re, shlex, subprocess, sys, tempfile, urllib.parse, urllib.request
from pathlib import Path

UA = {"User-Agent": "postcards-out-of-time/1.0"}


class Trouble(Exception):
    """Something a person can act on. 说得清楚的毛病。"""


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def run(cmd, words="", timeout=900, **fill):
    """Run a command from the settings. No shell: placeholders cannot turn into commands."""
    argv = [p.format(**fill) if "{" in p else p for p in shlex.split(cmd)]
    try:
        r = subprocess.run(argv, input=words, capture_output=True, text=True, timeout=timeout)
    except FileNotFoundError:
        raise Trouble(f"{argv[0]}: no such program")
    except subprocess.TimeoutExpired:
        raise Trouble(f"{argv[0]}: no answer after {timeout // 60} minutes")
    if r.returncode:
        last = [x.strip().splitlines()[-1][:300] for x in (r.stdout, r.stderr) if x.strip()]      # some programs explain themselves on stdout
        raise Trouble(f"{argv[0]}: " + (" | ".join(last) or f"exit {r.returncode}"))
    return r.stdout


def fetch(url, body=None, headers=None, timeout=300, limit=40_000_000):
    if not url.startswith(("https://", "http://")):
        raise Trouble("not a web address: " + url[:80])
    h = {**UA, **(headers or {})}
    if body is not None:
        body, h["Content-Type"] = json.dumps(body, ensure_ascii=False).encode(), "application/json"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, body, h), timeout=timeout) as r:
            b = r.read(limit + 1)
    except urllib.error.HTTPError as e:
        raise Trouble(f"{urllib.parse.urlparse(url).netloc} said {e.code}: {e.read(400).decode('utf-8', 'replace')}")
    except (urllib.error.URLError, TimeoutError) as e:
        raise Trouble(f"{urllib.parse.urlparse(url).netloc}: {getattr(e, 'reason', e)}")
    if len(b) > limit:
        raise Trouble("too large: " + url[:80])
    return b


# ---------------------------------------------------------------- words 写信

def find_json(text):
    """The outermost {...} in what a program printed."""
    a, b = text.find("{"), text.rfind("}")
    try:
        return json.loads(text[a : b + 1])
    except ValueError as e:
        raise Trouble(f"the writer did not answer with JSON ({e})")


class Writer:
    """One conversation about one letter: write(), then fix() until it passes."""

    def __init__(self, s, schema):
        self.s, self.schema, self.said = s, schema, []

    def ask(self, words):
        how = self.s["WRITER"]
        if how == "claude":
            return self.claude(words)
        self.said.append(words)
        prompt = "\n\n".join(self.said)
        if how == "command":
            shape = "Answer with one JSON object and nothing else. It must match this schema:\n" + json.dumps(self.schema, ensure_ascii=False)
            draft = find_json(run(self.s["WRITER_COMMAND"], prompt + "\n\n" + shape, timeout=1800))
        elif how == "url":
            d = json.loads(fetch(self.s["WRITER_URL"], {"prompt": prompt, "schema": self.schema}, timeout=1800))
            draft = d if "body" in d else find_json(d.get("text", ""))
        else:
            raise Trouble(f"WRITER={how}? claude, command or url")
        self.said.append("Your draft:\n" + json.dumps(draft, ensure_ascii=False))
        return draft

    def claude(self, words):
        try:
            import anthropic
        except ImportError:
            raise Trouble("pip install anthropic, or set WRITER=command")
        self.said.append({"role": "user", "content": words})
        try:
            with anthropic.Anthropic().beta.messages.stream(
                model=self.s["WRITER_MODEL"], max_tokens=64000, messages=self.said,
                output_config={"effort": "high", "format": {"type": "json_schema", "schema": self.schema}},
                betas=["server-side-fallback-2026-07-01"], fallbacks="default",    # if a request is declined, another model picks it up
            ) as stream:
                r = stream.get_final_message()
        except anthropic.AuthenticationError:
            raise Trouble("Claude did not accept the key: set ANTHROPIC_API_KEY, or run `ant auth login`")
        except anthropic.RateLimitError:
            raise Trouble("Claude is rate limited, try again later")
        except anthropic.APIStatusError as e:
            raise Trouble(f"Claude said {e.status_code}: {e.message}")
        except anthropic.APIConnectionError as e:
            raise Trouble(f"could not reach Claude: {e}")
        if r.stop_reason != "end_turn":
            raise Trouble(f"the letter was not finished ({r.stop_reason})")
        self.said.append({"role": "assistant", "content": r.content})
        return json.loads("".join(b.text for b in r.content if b.type == "text"))


# ---------------------------------------------------------------- pictures 画图

TAIL = " No text, letters, numbers or signature anywhere. No face seen from the front. Fine detail, the feel of a printed postcard."
PAPER = ("The front of an envelope as a flat sheet of paper, photographed straight on in even light. The paper fills the whole canvas: no envelope outline, no shadow, no table. {} "
         "The middle stays clean and even in colour, because an address is written there later; ornament only along the edges or one side. No text, letters, numbers, seals, stamps or people.")
SIZES = {"3:2": "1536x1024", "2:3": "1024x1536"}


def picture(s, words, shape):
    """Bytes of one picture, 3:2 or 2:3."""
    how = s["PICTURES"]
    if how == "openai":
        if not s["IMAGE_KEY"]:
            raise Trouble("IMAGE_KEY is empty")
        d = json.loads(fetch(s["IMAGE_BASE"].rstrip("/") + "/images/generations",
                             {"model": s["IMAGE_MODEL"], "prompt": words, "n": 1, "size": SIZES[shape]}, {"Authorization": "Bearer " + s["IMAGE_KEY"]}, timeout=600))
        item = (d.get("data") or [{}])[0]
        if item.get("b64_json"):
            return base64.b64decode(item["b64_json"])
        if item.get("url"):
            return fetch(item["url"])
        raise Trouble("the picture service answered without a picture")
    if how == "command":
        with tempfile.TemporaryDirectory() as t:
            out = Path(t) / "picture.png"
            run(s["IMAGE_COMMAND"], words, out=str(out), shape=shape, size=SIZES[shape])
            if not out.exists():
                raise Trouble("IMAGE_COMMAND finished without writing {out}")
            return out.read_bytes()
    if how == "codex":
        return codex(s, words, shape)
    raise Trouble(f"PICTURES={how}? openai, codex, command or off")


def codex(s, words, shape):
    """Codex draws with the ChatGPT account it is signed in with. Slow, and needs no key."""
    ask = (f"Call the image generation tool exactly once to draw one picture, aspect {shape} ({SIZES[shape]}). Run no commands, read and write no files, do nothing else. "
           f"When it is drawn answer with one word: done. If the tool refuses or fails, copy its message.\n\nThe picture:\n{words}")
    with tempfile.TemporaryDirectory() as t:
        said, thread = "", ""
        for line in run(f"{shlex.quote(s['CODEX'])} exec --json --skip-git-repo-check --ephemeral --ignore-user-config --sandbox read-only -c model_reasoning_effort=low -C {shlex.quote(t)} -",
                        ask, timeout=600).splitlines():
            try:
                e = json.loads(line)
            except ValueError:
                continue
            thread = e.get("thread_id", thread) if e.get("type") == "thread.started" else thread
            if e.get("type") == "item.completed" and e["item"].get("type") == "agent_message":
                said = e["item"].get("text", "")
    d = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")) / "generated_images" / thread
    made = sorted(d.glob("*.png"), key=lambda p: p.stat().st_mtime) if re.fullmatch(r"[0-9a-f-]{8,64}", thread) and d.is_dir() else []
    if not made:
        raise Trouble("Codex drew nothing: " + (said or "it did not say why")[:300])
    return made[-1].read_bytes()


def image():
    try:
        from PIL import Image
        return Image
    except ImportError:
        raise Trouble("pip install pillow (it cuts the pictures to size), or set PICTURES=off")


def cut(raw, w, h, *outs):
    """Crop to w:h around the middle and save one file per (path, width). Returns how bright the middle is, 0 to 255."""
    Image = image()
    im = Image.open(io.BytesIO(raw)).convert("RGB")
    W, H = im.size
    k = min(W / w, H / h)
    cw, ch = round(w * k), round(h * k)
    im = im.crop(((W - cw) // 2, (H - ch) // 2, (W - cw) // 2 + cw, (H - ch) // 2 + ch))
    for path, width in outs:
        im.resize((width, round(width * h / w)), Image.LANCZOS).save(path, quality=86)
    return im.convert("L").crop((cw // 4, ch // 4, cw * 3 // 4, ch * 3 // 4)).resize((1, 1), Image.BOX).getpixel((0, 0))


# ---------------------------------------------------------------- the song 配歌

def song(s, wishes, words, folder):
    """Puts a song into the folder. Returns (file name, title to show) or None."""
    how = s["MUSIC"]
    if how == "off":
        return None
    if how == "command":
        out = folder / "song.mp3"
        run(s["MUSIC_COMMAND"], words, out=str(out))
        return (out.name, wishes[0] if wishes else "") if out.exists() else None
    if how == "folder":
        files = [f for f in Path(s["MUSIC_FOLDER"]).expanduser().rglob("*") if f.suffix.lower() in (".mp3", ".m4a", ".wav")]
        best = max(files, key=lambda f: max([match(q, f.stem) for q in wishes] or [0]), default=None)
        if not best:
            raise Trouble("MUSIC_FOLDER has no mp3, m4a or wav")
        (folder / ("song" + best.suffix.lower())).write_bytes(best.read_bytes())
        return "song" + best.suffix.lower(), best.stem
    if how == "free":
        return free(wishes, folder)
    raise Trouble(f"MUSIC={how}? free, folder, command or off")


def match(q, name):
    a, b = (set(re.findall(r"\w{2,}", x.lower())) for x in (q, name))
    return len(a & b) / max(1, len(a))


def plain(html):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", str(html or ""))).strip()


def commons(q):
    """Recordings on Wikimedia Commons: concert music in the public domain, mostly."""
    d = json.loads(fetch("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({
        "action": "query", "format": "json", "generator": "search", "gsrsearch": q + " filetype:audio", "gsrnamespace": 6, "gsrlimit": 12,
        "prop": "videoinfo", "viprop": "url|size|derivatives|extmetadata", "viextmetadatafilter": "LicenseShortName|LicenseUrl|Artist"}), timeout=40))
    for p in (d.get("query") or {}).get("pages", {}).values():
        v = (p.get("videoinfo") or [{}])[0]
        m = {k: plain(x.get("value")) for k, x in (v.get("extmetadata") or {}).items()}
        mp3 = next((x["src"] for x in v.get("derivatives") or [] if x.get("transcodekey") == "mp3"), "")
        yield {"title": re.sub(r"\.\w{3,4}$", "", p["title"].partition(":")[2]), "creator": m.get("Artist", ""), "license": m.get("LicenseShortName", ""), "license_url": m.get("LicenseUrl", ""),
               "page": v.get("descriptionurl", ""), "seconds": v.get("duration") or 0, "url": mp3 or v.get("url", "")}


def openverse(q):
    """Recordings from Freesound, Jamendo and others."""
    d = json.loads(fetch("https://api.openverse.org/v1/audio/?" + urllib.parse.urlencode({"q": q, "license": "cc0,pdm,by", "page_size": 20, "mature": "false"}), timeout=40))
    for x in d.get("results", []):
        name = {"cc0": "CC0", "pdm": "Public domain"}.get(x["license"], f"CC BY {x.get('license_version') or ''}".strip())
        yield {"title": re.sub(r"\.(wav|mp3|ogg|flac)$", "", x.get("title") or "", flags=re.I), "creator": x.get("creator") or "", "license": name, "license_url": x.get("license_url") or "",
               "page": x.get("foreign_landing_url") or "", "seconds": (x.get("duration") or 0) / 1000, "url": x.get("url") or ""}


def free(wishes, folder):
    """A recording anybody may use: public domain, CC0 or CC BY. The credit goes into the title, which the letter shows. 出处写在歌名后面。"""
    found = []
    for q in wishes:
        for where in (commons, openverse):
            try:
                for x in where(q):
                    if re.match(r"(public domain|pdm|cc0|cc by \d)", x["license"], re.I) and 45 <= x["seconds"] <= 600 and x["url"].split("?")[0].endswith(".mp3"):
                        found.append((match(q, x["title"] + " " + x["creator"]), x))
            except Trouble as e:
                log("[song]", e)
            found.sort(key=lambda f: -f[0])
            if found and found[0][0] >= 0.7:
                break
        if found and found[0][0] >= 0.7:
            break
    for score, x in found[:4]:
        if score < 0.5:
            break
        try:
            b = fetch(x["url"], timeout=120, limit=25_000_000)
        except Trouble as e:
            log("[song]", e)
            continue
        if b[:3] == b"ID3" or (b[:1] == b"\xff" and b[1] & 0xE0 == 0xE0):
            (folder / "song.mp3").write_bytes(b)
            (folder / "song.json").write_text(json.dumps(x, ensure_ascii=False, indent=1), "utf-8")
            who = "" if not x["creator"] or len(x["creator"]) > 60 or match(x["creator"], x["title"]) > 0.5 else " · " + x["creator"]
            return "song.mp3", x["title"].strip() + who + (" · " + x["license"] if x["license"].lower().startswith("cc by") else "")
    return None
