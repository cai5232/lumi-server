#!/usr/bin/env python3
"""定期从候选池筛选疑似梗，再通过当前配置的搜索模式查证入库。"""
import json

from common import (
    MAX_CANDIDATES,
    MAX_PICK,
    chat,
    db,
    known_terms,
    log,
    lookup,
    parse_json,
    save_meme,
)

FILTER_PROMPT = """下面是最近几天中文互联网各热榜的标题（后面括号里是出现次数和来源）。
帮我挑出里面可能是「网络梗/流行语」的说法——会被网友反复套用的句式、新词、新外号、名场面台词，
AI 圈的梗也算。纯新闻事件、比赛结果、商品、普通提问都不要。已经收录过的不要：{known}
宁缺毋滥，最多挑 {n} 个，出现次数多、跨多个榜的优先。
只输出 JSON 数组：[{{"term": "梗本身的说法（从标题里抽出来，不是整句标题）", "hint": "它出现在哪条标题里"}}]
一个都没有就输出 []。

{lines}"""


def main():
    conn = db()
    rows = conn.execute(
        "SELECT title, sources, hits FROM candidates WHERE digested=0 "
        "ORDER BY hits DESC, last_seen DESC LIMIT ?", (MAX_CANDIDATES,)
    ).fetchall()
    if not rows:
        log({"job": "digest", "note": "no candidates"})
        return

    lines = "\n".join(f"{row['title']}（{row['hits']}次，{row['sources']}）" for row in rows)
    known = "、".join(known_terms(conn)) or "无"
    text, filter_usage, _ = chat(FILTER_PROMPT.format(known=known, n=MAX_PICK, lines=lines))
    picks = parse_json(text) or []
    if not isinstance(picks, list):
        picks = []
    conn.execute("UPDATE candidates SET digested=1 WHERE digested=0")
    conn.commit()

    saved, rejected, usages = [], [], [{"stage": "filter", "usage": filter_usage}]
    for pick in picks[:MAX_PICK]:
        if not isinstance(pick, dict) or not pick.get("term"):
            continue
        try:
            info, usage = lookup(pick["term"], pick.get("hint", ""))
            usages.append({"stage": "lookup", "term": pick["term"], "usage": usage})
        except Exception as exc:
            rejected.append([pick.get("term"), f"{type(exc).__name__}: {str(exc)[:200]}"])
            continue
        if info and info.get("is_meme") and info.get("name"):
            save_meme(conn, info, "auto")
            saved.append(info["name"])
        else:
            rejected.append([pick["term"], "not meme"])

    log({"job": "digest", "candidates": len(rows), "picks": picks, "saved": saved,
         "rejected": rejected, "usage": usages})
    print(json.dumps({"candidates": len(rows), "picks": [p.get("term") for p in picks],
                      "saved": saved, "rejected": rejected}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
