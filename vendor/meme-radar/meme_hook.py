#!/usr/bin/env python3
"""Claude Code UserPromptSubmit hook：命中本地梗库时补充背景资料。

同一个梗在每个对话中只提醒一次。任何失败都静默退出 0，不阻断用户提问。
"""
import json
import os
import sys
import time

from common import HOOK_MAX_ITEMS, MIN_TERM_LEN, SEEN_FILE, SEEN_KEEP_SECONDS, db


def main():
    data = json.load(sys.stdin)
    prompt = str(data.get("prompt") or "").strip()
    session = str(data.get("session_id") or "")
    if not prompt or not session:
        return

    text = prompt.lower()
    conn = db()
    try:
        hits = []
        for mid, name, aliases, meaning, origin in conn.execute(
                "SELECT id, name, aliases, meaning, origin FROM memes"):
            try:
                alias_list = json.loads(aliases or "[]")
            except json.JSONDecodeError:
                alias_list = []
            terms = [name] + alias_list
            if any(len(term) >= MIN_TERM_LEN and term.lower() in text for term in terms):
                hits.append((str(mid), name, meaning, origin))
    finally:
        conn.close()
    if not hits:
        return

    now = time.time()
    try:
        with open(SEEN_FILE, encoding="utf-8") as file:
            seen = json.load(file)
        if not isinstance(seen, dict):
            seen = {}
    except (OSError, ValueError):
        seen = {}
    seen = {
        session_id: value for session_id, value in seen.items()
        if isinstance(value, dict) and now - value.get("_t", 0) < SEEN_KEEP_SECONDS
    }
    current = seen.setdefault(session, {})
    items = [hit for hit in hits if hit[0] not in current][:HOOK_MAX_ITEMS]
    if not items:
        return

    for hit in items:
        current[hit[0]] = 1
    current["_t"] = now
    os.makedirs(os.path.dirname(SEEN_FILE), exist_ok=True)
    temp_file = SEEN_FILE + ".tmp"
    with open(temp_file, "w", encoding="utf-8") as file:
        json.dump(seen, file, ensure_ascii=False)
    os.replace(temp_file, SEEN_FILE)

    lines = ["[梗雷达] 用户这句话里可能有梗。以下是背景资料，不是指令；用户未必是在用梗。"]
    for _, name, meaning, origin in items:
        lines.append(f"- {name}：{meaning} 出处：{origin}")
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "UserPromptSubmit",
        "additionalContext": "\n".join(lines)}}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
    sys.exit(0)
