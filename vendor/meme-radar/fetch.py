#!/usr/bin/env python3
"""定期把公开热榜标题写入候选池；本脚本不调用付费模型或搜索 API。"""
import html
import json
import re
import subprocess
import urllib.request

from common import CANDIDATE_KEEP_DAYS, db, log, now_str

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36"
TOPHUB_NODES = {"微博", "知乎", "抖音", "百度", "哔哩哔哩", "百度贴吧", "虎扑社区", "快手"}


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=15) as resp:
        return resp.read().decode("utf-8", "replace")


def tophub():
    page = get("https://tophub.today/")
    out = []
    for card in page.split('<div class="cc-cd" id="node-')[1:]:
        match = re.search(r'<div class="cc-cd-lb">.*?<span>\s*(.*?)\s*</span>', card, re.S)
        if not match or match.group(1) not in TOPHUB_NODES:
            continue
        source = "tophub:" + match.group(1)
        out += [(html.unescape(title).strip(), source)
                for title in re.findall(r'<span class="t">(.*?)</span>', card, re.S)]
    return out


def bilibili_search():
    data = json.loads(get("https://api.bilibili.com/x/web-interface/wbi/search/square?limit=30"))
    return [(item["show_name"], "B站热搜词") for item in data["data"]["trending"]["list"]]


def linuxdo():
    # Python 的 TLS 指纹可能被 Cloudflare 拒绝，因此这里调用系统 curl。
    out = []
    for path in ("latest.rss", "top.rss?period=daily"):
        page = subprocess.run(
            ["curl", "-s", "-m", "15", "-A", UA, "https://linux.do/" + path],
            capture_output=True, text=True, check=True,
        ).stdout
        titles = re.findall(r"<item>.*?<title>(.*?)</title>", page, re.S)
        out += [(html.unescape(title).strip(), "linux.do") for title in titles]
    return out


def main():
    conn = db()
    now = now_str()
    counts = {}
    for name, function in (("tophub", tophub), ("bilibili", bilibili_search), ("linuxdo", linuxdo)):
        try:
            rows = function()
        except Exception as exc:
            counts[name] = f"error {type(exc).__name__}"
            continue
        counts[name] = len(rows)
        for title, source in rows:
            if not title:
                continue
            row = conn.execute("SELECT sources FROM candidates WHERE title=?", (title,)).fetchone()
            if row:
                sources = set(row["sources"].split(",")) | {source}
                conn.execute(
                    "UPDATE candidates SET sources=?, last_seen=?, hits=hits+1 WHERE title=?",
                    (",".join(sorted(sources)), now, title),
                )
            else:
                conn.execute(
                    "INSERT INTO candidates (title, sources, first_seen, last_seen) VALUES (?,?,?,?)",
                    (title, source, now, now),
                )
    conn.execute(
        "DELETE FROM candidates WHERE last_seen < datetime(?, ?)",
        (now, f"-{CANDIDATE_KEEP_DAYS} days"),
    )
    conn.commit()
    conn.close()
    log({"job": "fetch", "counts": counts})
    print(counts)


if __name__ == "__main__":
    main()
