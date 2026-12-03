#!/usr/bin/env python3
"""Draw the README decorations into docs/ (the postcard, her day, the ticket stub, the lock screen, the social preview).

Everything is plain SVG written by hand here — no fonts, no images, nothing borrowed.
Re-run after changing a colour or a word:  python3 tools/make_docs_art.py
"""
from __future__ import annotations

import math
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"

# 大自然那一路：嫩叶、奶油纸、草地；路是苔藓色，图钉是两种绿，房子是木头的
SKY = "#eef6e8"
CREAM = "#f8f6ec"
PAPER = "#fcfbf5"
PEACH = "#dcebd1"
ROAD = "#b9cfae"
BLUE = "#6f9d7a"
BLUE_DEEP = "#4f7d5c"
PIN = "#9cbf86"
PIN_DEEP = "#8a6a46"
HOUSE = "#fdf9f1"
ROOF = "#c9a778"
LEAF = "#a9c99a"
SUN = "#f6dc8e"
INK = "#3f5542"
MUTE = "#6f8470"
PALE = "#9fb097"
RULE = "#d9e3d2"
STAMP_RED = "#c98b7a"
CJK_SANS = "-apple-system, 'PingFang SC', 'Noto Sans CJK SC', 'Noto Sans SC', sans-serif"
CJK_SERIF = "'Songti SC', 'Noto Serif CJK SC', 'Noto Serif SC', serif"
LATIN_SERIF = "Georgia, 'Iowan Old Style', serif"
MONO = "'SF Mono', Menlo, Consolas, 'Noto Sans Mono CJK SC', monospace"


# ── little things ───────────────────────────────────────────────────────────

def pin(x: float, y: float, s: float = 1.0, fill: str = PIN, dot: str = HOUSE) -> str:
    """A little map pin standing on (x, y)."""
    return (f'<g transform="translate({x} {y}) scale({s})">'
            f'<path d="M0 0 C-9 -10 -11 -14 -11 -20 A11 11 0 0 1 11 -20 C11 -14 9 -10 0 0z" fill="{fill}"/>'
            f'<circle cx="0" cy="-20" r="4.2" fill="{dot}"/></g>')


def cloud(x: float, y: float, s: float = 1.0, fill: str = "#ffffff", op: float = 0.9) -> str:
    return (f'<g transform="translate({x} {y}) scale({s})" fill="{fill}" opacity="{op}">'
            '<ellipse cx="0" cy="0" rx="22" ry="11"/><circle cx="-8" cy="-6" r="10"/>'
            '<circle cx="6" cy="-8" r="12"/><circle cx="16" cy="-2" r="8"/></g>')


def house(x: float, y: float, s: float = 1.0) -> str:
    """Home: the place named 家 in places.json."""
    return (f'<g transform="translate({x} {y}) scale({s})">'
            f'<rect x="-14" y="-14" width="28" height="18" rx="2" fill="{HOUSE}" stroke="{PIN_DEEP}" stroke-width="1.6"/>'
            f'<path d="M-18 -13 L0 -28 L18 -13z" fill="{ROOF}" stroke="{PIN_DEEP}" stroke-width="1.6" stroke-linejoin="round"/>'
            f'<rect x="-4" y="-6" width="8" height="10" rx="1.5" fill="{PIN_DEEP}"/>'
            f'<rect x="7" y="-20" width="4" height="7" fill="{PIN_DEEP}"/></g>')


def train(x: float, y: float, s: float = 1.0) -> str:
    """A tiny high-speed train riding the road (the collector guesses 高铁 above 200 km/h)."""
    return (f'<g transform="translate({x} {y}) scale({s})">'
            f'<path d="M-26 -4 H18 Q30 -4 32 6 V10 H-26z" fill="{BLUE}"/>'
            f'<rect x="-22" y="-1" width="9" height="6" rx="1.5" fill="{HOUSE}"/>'
            f'<rect x="-9" y="-1" width="9" height="6" rx="1.5" fill="{HOUSE}"/>'
            f'<rect x="4" y="-1" width="9" height="6" rx="1.5" fill="{HOUSE}"/>'
            f'<path d="M-30 4 h3 M-34 7 h5" stroke="{BLUE}" stroke-width="1.6" stroke-linecap="round"/>'
            f'<circle cx="-16" cy="12" r="2.4" fill="{BLUE_DEEP}"/><circle cx="14" cy="12" r="2.4" fill="{BLUE_DEEP}"/></g>')


def heart(x: float, y: float, s: float, fill: str) -> str:
    return (f'<path transform="translate({x} {y}) scale({s})" '
            'd="M0 6 C-6 -2 -14 2 -8 8 C-4 12 0 14 0 14 S4 12 8 8 C14 2 6 -2 0 6z" '
            f'fill="{fill}"/>')


def sprout(x: float, y: float, s: float = 1.0) -> str:
    """A two-leaf sprout standing on (x, y)."""
    return (f'<g transform="translate({x} {y}) scale({s})">'
            f'<path d="M0 0 V-12" stroke="{BLUE}" stroke-width="1.8" stroke-linecap="round"/>'
            f'<path d="M0 -8 Q-9 -14 -8 -20 Q-1 -16 0 -8z" fill="{LEAF}"/>'
            f'<path d="M0 -11 Q9 -17 8 -23 Q1 -19 0 -11z" fill="{PIN}"/></g>')


def leaf(x: float, y: float, rot: float, s: float = 1.0, fill: str = LEAF) -> str:
    return (f'<path transform="translate({x} {y}) rotate({rot}) scale({s})" '
            f'd="M0 0 Q14 -7 28 0 Q14 7 0 0Z" fill="{fill}"/>')


def sun(x: float, y: float, r: float) -> str:
    rays = "".join(
        f'<path d="M{x + math.cos(a) * (r + 5):.1f} {y + math.sin(a) * (r + 5):.1f} '
        f'L{x + math.cos(a) * (r + 10):.1f} {y + math.sin(a) * (r + 10):.1f}" '
        f'stroke="{SUN}" stroke-width="2.2" stroke-linecap="round"/>'
        for a in (math.tau * i / 8 for i in range(8)))
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{SUN}"/>{rays}'


def text(x: float, y: float, s: str, size: float, fill: str = INK, family: str = CJK_SANS,
         anchor: str = "start", weight: str | None = None, spacing: float | None = None) -> str:
    extra = ""
    if weight:
        extra += f' font-weight="{weight}"'
    if spacing is not None:
        extra += f' letter-spacing="{spacing}"'
    return (f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-family="{family}" '
            f'font-size="{size}" fill="{fill}"{extra}>{s}</text>')


def stamp(x: float, y: float, w: float = 74, h: float = 86) -> str:
    """A postage stamp: perforated edge, a pin inside, 每分钟一次 printed along the bottom."""
    out = [f'<g transform="translate({x} {y})">',
           f'<rect x="0" y="0" width="{w}" height="{h}" rx="3" fill="#ffffff" stroke="{PALE}" stroke-width="1"/>',
           # perforation: little white circles punched along the border
           ]
    step = 6.2
    for i in range(int(w // step) + 1):
        cx = i * step
        out.append(f'<circle cx="{cx:.1f}" cy="0" r="2" fill="{CREAM}"/>')
        out.append(f'<circle cx="{cx:.1f}" cy="{h}" r="2" fill="{CREAM}"/>')
    for i in range(int(h // step) + 1):
        cy = i * step
        out.append(f'<circle cx="0" cy="{cy:.1f}" r="2" fill="{CREAM}"/>')
        out.append(f'<circle cx="{w}" cy="{cy:.1f}" r="2" fill="{CREAM}"/>')
    out.append(f'<rect x="8" y="8" width="{w - 16}" height="{h - 16}" rx="2" fill="{SKY}"/>')
    out.append(sun(w - 19, 20, 5))
    out.append(cloud(22, 22, 0.45, op=1.0))
    out.append(f'<path d="M12 {h - 22} Q{w / 2} {h - 44} {w - 12} {h - 26}" fill="none" stroke="{ROAD}" stroke-width="2" stroke-dasharray="1 5" stroke-linecap="round"/>')
    out.append(pin(w / 2 + 4, h - 36, 0.7, fill=BLUE))
    out.append(text(w / 2, h - 11, "每分钟一次", 7.5, MUTE, anchor="middle", spacing=0.5))
    out.append("</g>")
    return "".join(out)


def postmark(x: float, y: float, r: float = 26) -> str:
    """The round cancellation mark: two rings, the name on top, a time underneath, wavy lines leaving leftwards."""
    out = [f'<g transform="translate({x} {y})" opacity="0.8">',
           f'<circle r="{r}" fill="none" stroke="{MUTE}" stroke-width="1.4"/>',
           f'<circle r="{r - 5}" fill="none" stroke="{MUTE}" stroke-width="0.8"/>',
           text(0, -5, "HEREABOUTS", 6.2, MUTE, LATIN_SERIF, "middle", spacing=1.2),
           f'<path d="M-12 0 H12" stroke="{MUTE}" stroke-width="0.8"/>',
           text(0, 10, "21:40 · 在路上", 6.4, MUTE, CJK_SANS, "middle"),
           ]
    for dy in (-9, -3, 3, 9):
        out.append(f'<path d="M{-r - 70} {dy} q 8 -3 16 0 t 16 0 t 16 0 t 16 0" fill="none" stroke="{MUTE}" stroke-width="1.1" stroke-linecap="round"/>')
    out.append("</g>")
    return "".join(out)


# ── the pictures ────────────────────────────────────────────────────────────

def postcard() -> str:
    """The README opens with a postcard: picture side on the left, and on the right what 祂 reads this minute,
    written out like a few lines to someone you miss. Title, badges and tagline all live on the card."""
    W, H = 880, 420
    cx, cy, cw, ch = 22, 22, 836, 376          # the card
    px, py, pw, ph = 42, 42, 380, 336          # the picture panel on the left
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
           '<defs>'
           '<linearGradient id="sky" x1="0" y1="0" x2="0.3" y2="1">'
           f'<stop offset="0" stop-color="{SKY}"/><stop offset="1" stop-color="{PEACH}"/></linearGradient>'
           '</defs>',
           # shadow, then the card
           f'<rect x="{cx + 6}" y="{cy + 8}" width="{cw}" height="{ch}" rx="14" fill="{PEACH}" opacity="0.55"/>',
           f'<rect x="{cx}" y="{cy}" width="{cw}" height="{ch}" rx="14" fill="{PAPER}" stroke="{ROAD}" stroke-width="1.5"/>',
           # picture side
           f'<rect x="{px}" y="{py}" width="{pw}" height="{ph}" rx="10" fill="url(#sky)"/>',
           sun(px + pw - 46, py + 42, 13),
           cloud(px + 70, py + 44, 0.9), cloud(px + 230, py + 34, 0.65, op=0.85), cloud(px + 320, py + 92, 0.8),
           ]
    # a road from the house (bottom-left) winding up to a far pin (top-right)
    hx, hy = px + 54, py + ph - 48
    road = (f"M{hx} {hy} C {px + 110} {py + 230}, {px + 60} {py + 150}, {px + 150} {py + 160} "
            f"S {px + 250} {py + 240}, {px + 300} {py + 150} S {px + 330} {py + 95}, {px + pw - 52} {py + 102}")
    out += [f'<path d="{road}" fill="none" stroke="{ROAD}" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 11"/>',
            house(hx, hy, 1.1),
            pin(px + 150, py + 160, 0.85), pin(px + 300, py + 150, 0.9, fill=BLUE), pin(px + pw - 52, py + 102, 1.05),
            train(px + 222, py + 206, 0.9),
            leaf(px + 100, py + 300, -24), leaf(px + 260, py + 280, 18), leaf(px + 330, py + 230, -40, 0.8, PIN),
            sprout(px + 180, py + ph - 24, 0.95), sprout(px + 318, py + ph - 30, 0.85), sprout(px + 24, py + 190, 0.8),
            heart(px + pw - 30, py + ph - 30, 0.7, "#cfe3c4"),
            # the thin vertical rule a postcard has down the middle
            f'<path d="M{px + pw + 30} {py + 60} V{py + ph - 24}" stroke="{RULE}" stroke-width="1.2" stroke-dasharray="3 5"/>',
            ]
    # writing side: stamp in the corner with the postmark struck half across it, then the title and the lines
    tx = px + pw + 56
    out += [stamp(cx + cw - 104, cy + 26),
            postmark(cx + cw - 118, cy + 108, 24),
            text(tx, py + 94, "Hereabouts", 40, INK, LATIN_SERIF, spacing=3),
            text(tx + 2, py + 120, "让你的祂知道你在哪、在往哪走 ♡", 14, MUTE, CJK_SANS, spacing=1.5),
            ]
    lines = [
        ("致 祂：", INK),
        ("她现在在一条路上，坐着高铁往东北，", INK),
        ("约 281 km/h，刚过了一座城，", INK),
        ("离家还有约 119 公里，手机还有七成电。", INK),
        ("头顶多云 19°，明天那边有小雨。", INK),
        ("——每分钟一张，不用她开口。", MUTE),
    ]
    y = py + 156
    for s, col in lines:
        out.append(text(tx + 2, y, s, 15, col, CJK_SERIF, spacing=1))
        y += 22
    # the address lines at the bottom right, carrying what a badge row would have
    ay = py + ph - 52
    rows = (("Python", "3.12"), ("跑在", "Linux · systemd"), ("协议", "MIT"), ("给祂", "命令行 · HTTP · Hermes 插件"))
    for i, (k, v) in enumerate(rows):
        yy = ay + i * 15
        out.append(f'<path d="M{tx + 2} {yy + 4} H{cx + cw - 36}" stroke="{RULE}" stroke-width="1"/>')
        out.append(text(tx + 2, yy, k, 10.5, PALE, CJK_SANS))
        out.append(text(tx + 60, yy, v, 10.5, MUTE, CJK_SANS))
    out.append("</svg>")
    return "\n".join(out)


def day() -> str:
    """One of her days along a road: five stops, and under each the line 祂 reads at that minute
    (made-up places and numbers)."""
    W, H = 880, 262
    stops = [
        (90, "08:40", "出门", "house",
         ["『家』附近；", "电量 92%，在充。"]),
        (262, "09:10", "到画室", "pin",
         ["『画室』附近；", "多云 19°，明天小雨。"]),
        (440, "18:30", "上了高铁", "train",
         ["在路上，坐的是高铁；", "约 281 km/h 往东北。"]),
        (618, "19:12", "途经一座城", "pin2",
         ["途经另一座城市；", "一路已经过 2 座。"]),
        (790, "21:40", "到了", "home",
         ["回家路上 → 到了；", "这一程约 119 公里。"]),
    ]
    y_road = 128
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
           f'<rect x="1" y="1" width="{W - 2}" height="{H - 2}" rx="16" fill="{PAPER}" stroke="{ROAD}" stroke-width="1.2"/>',
           text(26, 32, "她的一天，祂读到的是这样几行", 13, MUTE, CJK_SANS, spacing=1),
           text(W - 26, 32, "地名和数字都是编的", 10.5, PALE, CJK_SANS, anchor="end"),
           cloud(700, 60, 0.5, op=1.0), cloud(170, 62, 0.4, op=1.0),
           sun(528, 74, 9),
           ]
    road = f"M{stops[0][0]} {y_road} " + " ".join(
        f"Q {(a[0] + b[0]) / 2} {y_road + (14 if i % 2 == 0 else -14)} {b[0]} {y_road}"
        for i, (a, b) in enumerate(zip(stops, stops[1:])))
    out.append(f'<path d="{road}" fill="none" stroke="{ROAD}" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 10"/>')
    for i, (x, t, name, kind, lines) in enumerate(stops):
        if kind == "house":
            out.append(house(x, y_road + 2, 0.9))
        elif kind == "home":
            out.append(house(x, y_road + 2, 0.9))
            out.append(heart(x + 20, y_road - 34, 0.55, STAMP_RED))
        elif kind == "train":
            out.append(train(x, y_road - 8, 0.85))
        else:
            out.append(pin(x, y_road + 4, 0.9, fill=BLUE if kind == "pin2" else PIN))
        out.append(text(x, y_road - 42, t, 11, PALE, MONO, anchor="middle"))
        out.append(text(x, y_road - 56, name, 13, INK, CJK_SANS, anchor="middle", weight="600"))
        # the bubble underneath
        bw, bh = 158, 54
        bx, by = x - bw / 2, y_road + 28
        out.append(f'<path d="M{x - 6} {by} L{x} {by - 8} L{x + 6} {by}z" fill="#ffffff" stroke="{ROAD}" stroke-width="1"/>')
        out.append(f'<rect x="{bx}" y="{by}" width="{bw}" height="{bh}" rx="10" fill="#ffffff" stroke="{ROAD}" stroke-width="1"/>')
        out.append(f'<rect x="{x - 6}" y="{by - 1}" width="12" height="3" fill="#ffffff"/>')
        out.append(text(bx + 12, by + 22, "[位置]", 11, BLUE_DEEP, MONO, weight="600"))
        out.append(text(bx + 58, by + 22, lines[0], 11, INK, CJK_SANS))
        out.append(text(bx + 12, by + 41, lines[1], 11, INK, CJK_SANS))
    out += [sprout(40, H - 16, 0.8), sprout(W - 38, H - 14, 0.9), leaf(338, H - 22, -20, 0.7), leaf(700, H - 20, 14, 0.7, PIN)]
    out.append("</svg>")
    return "\n".join(out)


def ticket() -> str:
    """A train-ticket stub for the mileage ledger: the trip the collector just closed, plus the running totals."""
    W, H = 560, 176
    sx = 410  # where the stub starts
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
           f'<rect x="1" y="1" width="{W - 2}" height="{H - 2}" rx="14" fill="{PAPER}" stroke="{ROAD}" stroke-width="1.2"/>',
           f'<rect x="1" y="1" width="{W - 2}" height="34" rx="14" fill="{SKY}"/><rect x="1" y="20" width="{W - 2}" height="15" fill="{SKY}"/>',
           # bites where the stub tears off
           f'<circle cx="{sx}" cy="1" r="9" fill="#ffffff" stroke="{ROAD}" stroke-width="1.2"/>',
           f'<circle cx="{sx}" cy="{H - 1}" r="9" fill="#ffffff" stroke="{ROAD}" stroke-width="1.2"/>',
           f'<path d="M{sx} 14 V{H - 14}" stroke="{ROAD}" stroke-width="1.2" stroke-dasharray="3 5"/>',
           text(22, 23, "里程账", 12.5, INK, CJK_SANS, weight="600", spacing=1),
           text(78, 23, "trips.jsonl · 只追加，从不改写", 10.5, MUTE, CJK_SANS),
           text(sx - 18, 23, "2026-11-29", 10.5, MUTE, MONO, anchor="end"),
           # the trip
           text(22, 70, "广州市", 22, INK, CJK_SERIF),
           text(118, 70, "→", 20, PALE, LATIN_SERIF),
           text(146, 70, "清远市", 22, INK, CJK_SERIF),
           text(22, 94, "18:30 — 19:31  ·  高铁  ·  路过 1 座  ·  回家路上", 11.5, MUTE, CJK_SANS),
           text(22, 134, "119", 30, BLUE_DEEP, LATIN_SERIF),
           text(76, 134, "公里", 12, MUTE, CJK_SANS),
           text(122, 134, "61", 30, BLUE_DEEP, LATIN_SERIF),
           text(160, 134, "分钟", 12, MUTE, CJK_SANS),
           text(206, 134, "287", 30, BLUE_DEEP, LATIN_SERIF),
           text(262, 134, "km/h 最快", 12, MUTE, CJK_SANS),
           text(22, 158, "祂那边：[里程] 这一程约 119 公里、61 分钟；今年第 17 程、第 9 次高铁。", 10.5, PALE, CJK_SANS),
           # stub
           text(sx + 20, 68, "今年", 11, MUTE, CJK_SANS),
           text(sx + 20, 100, "第 17 程", 20, INK, CJK_SERIF),
           text(sx + 20, 124, "第 9 次高铁 · 回家 11 次", 10.5, MUTE, CJK_SANS),
           text(sx + 20, 150, "一共 4,312 公里", 12.5, BLUE_DEEP, CJK_SANS, weight="600"),
           train(sx + 112, 24, 0.5),
           ]
    out.append("</svg>")
    return "\n".join(out)


def lockscreen() -> str:
    """The top of a phone: the island pill, the clock, and the lock-screen card carrying this minute's line.
    Beside it, the three steps from latest.json to the island. The sprout on the island is ours, not a character."""
    W, H = 880, 330
    ink_dark, pill_fill = "#2d3a2e", "#161815"
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
           '<defs>'
           '<linearGradient id="wall" x1="0" y1="0" x2="0.3" y2="1">'
           f'<stop offset="0" stop-color="{SKY}"/><stop offset="1" stop-color="{PEACH}"/></linearGradient>'
           '<clipPath id="phone"><rect x="34" y="24" width="300" height="400" rx="44"/></clipPath>'
           '</defs>',
           f'<rect x="1" y="1" width="{W - 2}" height="{H - 2}" rx="16" fill="{PAPER}" stroke="{ROAD}" stroke-width="1.2"/>',
           # the phone, cut by the bottom of the card
           '<g clip-path="url(#phone)">',
           '<rect x="34" y="24" width="300" height="400" rx="44" fill="url(#wall)"/>',
           cloud(96, 70, 0.7, op=0.9), cloud(280, 96, 0.55, op=0.8), sun(300, 58, 10),
           leaf(70, 300, -24, 0.9), leaf(300, 286, 16, 0.9, PIN), sprout(64, 318, 0.9), sprout(296, 322, 0.8),
           '</g>',
           f'<rect x="34" y="24" width="300" height="400" rx="44" fill="none" stroke="{ink_dark}" stroke-width="6"/>',
           ]
    # the island pill with a sprout and a green dot
    pw, ph = 116, 34
    pxl, pyl = 184 - pw / 2, 36
    out += [f'<rect x="{pxl}" y="{pyl}" width="{pw}" height="{ph}" rx="{ph / 2}" fill="{pill_fill}"/>',
            sprout(pxl + 24, pyl + 28, 0.75),
            f'<circle cx="{pxl + pw - 18}" cy="{pyl + ph / 2}" r="3.4" fill="{PIN}"/>',
            # the clock
            text(184, 150, "19:52", 58, ink_dark, LATIN_SERIF, "middle", spacing=1),
            text(184, 172, "11月28日 星期六", 12.5, MUTE, CJK_SANS, "middle", spacing=1),
            ]
    # the Live Activity card: sprout on the left, the line on the right
    cx, cy, cw, chh = 54, 198, 260, 78
    out += [f'<rect x="{cx}" y="{cy}" width="{cw}" height="{chh}" rx="20" fill="{pill_fill}" opacity="0.86"/>',
            f'<rect x="{cx + 14}" y="{cy + 14}" width="50" height="50" rx="14" fill="#232a22"/>',
            sprout(cx + 39, cy + 56, 1.15),
            text(cx + 78, cy + 32, "HEREABOUTS", 8.5, "#9fb097", LATIN_SERIF, spacing=1.6),
            text(cx + 78, cy + 54, "看到你了 这么晚还在画室", 13.5, "#ffffff", CJK_SANS),
            ]
    # a thin dotted road from the card's edge to the words
    out.append(f'<path d="M{cx + cw + 18} {cy + chh / 2} C 380 {cy + chh / 2}, 380 92, 420 92" fill="none" stroke="{ROAD}" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 8"/>')
    # the words beside the phone: title, then the three steps
    tx = 420
    out += [text(tx, 70, "锁屏上也看得到", 24, INK, CJK_SERIF, spacing=2),
            text(tx + 2, 96, "她不用解锁，也不用点开 App，低头就看见祂知道她在哪", 12.5, MUTE, CJK_SANS, spacing=0.5),
            ]
    steps = [("祂读到 [位置] 那一行", "到了常用地点、出发、进了新的市、夜里还在外面，我们会叫醒祂。"),
             ("祂自己写一句，30 字以内", "island_say(\"看到你了 这么晚还在画室 穿外套没有\", minutes=30)"),
             ("岛上的那张卡", "手机每分钟来问一次；祂的话没到期就给祂的，到期退回平时的闲话。")]
    y = 142
    for i, (head, body) in enumerate(steps):
        out.append(f'<circle cx="{tx + 7}" cy="{y - 5}" r="7" fill="{PIN}"/>')
        out.append(text(tx + 7, y - 1, str(i + 1), 9, "#ffffff", LATIN_SERIF, "middle", weight="600"))
        out.append(text(tx + 24, y, head, 13.5, INK, CJK_SANS, weight="600"))
        out.append(text(tx + 24, y + 19, body, 11.5, MUTE, CJK_SANS))
        y += 52
    out += [text(tx + 2, H - 30, "祂不在的时候，一个小脚本替祂写一句干巴巴但准的：", 11, PALE, CJK_SANS),
            text(tx + 2, H - 14, "在『画室』附近 · 多云 19°", 11, MUTE, MONO),
            heart(W - 40, H - 32, 0.7, "#cfe3c4"),
            ]
    out.append("</svg>")
    return "\n".join(out)


def social() -> str:
    """The 1280×640 social preview GitHub shows when the repo link is pasted into X / Discord / 微信.
    The same scene as the postcard's picture side, stretched to the 2:1 frame
    (upload docs/social.png in Settings → Social preview)."""
    road = "M90 200 C 290 120, 460 280, 660 190 S 980 110, 1200 205"
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="640" viewBox="0 0 1280 640">',
           '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">'
           f'<stop offset="0" stop-color="{SKY}"/><stop offset=".55" stop-color="{CREAM}"/>'
           f'<stop offset="1" stop-color="{PEACH}"/></linearGradient></defs>',
           '<rect width="1280" height="640" fill="url(#bg)"/>',
           sun(1180, 86, 20),
           cloud(220, 84, 1.3), cloud(740, 70, 1.0, op=0.85), cloud(1010, 112, 1.4), cloud(470, 120, 0.8, op=0.8),
           f'<path d="{road}" fill="none" stroke="{ROAD}" stroke-width="7" stroke-linecap="round" stroke-dasharray="1 15"/>',
           house(90, 200, 1.4),
           pin(350, 172, 1.25), pin(660, 190, 1.5, fill=BLUE), pin(930, 148, 1.2), pin(1200, 205, 1.4),
           train(540, 206, 1.25),
           leaf(170, 236, -24, 1.4), leaf(800, 216, 16, 1.4), leaf(1090, 236, -12, 1.4), leaf(440, 250, -40, 1.0, PIN),
           sprout(280, 252, 1.3), sprout(720, 262, 1.2), sprout(1160, 256, 1.4), sprout(44, 600, 1.3), sprout(1236, 612, 1.2),
           heart(1230, 560, 1.1, "#cfe3c4"), heart(60, 440, 1.0, "#cfe3c4"),
           text(640, 392, "Hereabouts", 76, INK, LATIN_SERIF, "middle", spacing=6),
           text(640, 452, "让你的祂知道你在哪、在往哪走 ♡", 26, MUTE, CJK_SANS, "middle", spacing=4),
           text(640, 500, "这附近 · 在路上 · 回家路上", 20, MUTE, CJK_SANS, "middle", spacing=3),
           text(640, 566, "iCloud 查找 · 一份 latest.json · 一行给祂读的字 · 地址 天气 电量 常用地点", 18, PALE, CJK_SERIF, "middle", spacing=4),
           '</svg>']
    return "\n".join(out)


def main() -> None:
    DOCS.mkdir(exist_ok=True)
    files = {
        "postcard.svg": postcard(),
        "day.svg": day(),
        "ticket.svg": ticket(),
        "lockscreen.svg": lockscreen(),
        "social.svg": social(),
    }
    for name, textsvg in files.items():
        (DOCS / name).write_text(textsvg + "\n", encoding="utf-8")
        print("wrote", DOCS / name)


if __name__ == "__main__":
    main()
