#!/usr/bin/env python3
"""Read the 里程账 (trips.jsonl) the collector keeps: every finished trip, one line each.

  python3 trips.py                    # every trip, then a summary
  python3 trips.py --year 2026        # one year
  python3 trips.py --month 2026-11    # one month
  python3 trips.py --json             # the same as JSON (rows + summary)
  python3 trips.py --file /var/lib/hereabouts/trips.jsonl

The reading and summing live in the formatter (integrations/hermes-plugin/hereabouts_location/__init__.py),
so the [里程] line the model reads and this table can never disagree.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys

import context as ctx

SH = dt.timezone(dt.timedelta(hours=8))


def _clock(ts) -> str:
    return dt.datetime.fromtimestamp(float(ts), SH).strftime("%H:%M") if isinstance(ts, (int, float)) else "--:--"


def render(summary: dict, title: str) -> str:
    rows = summary["rows"]
    if not rows:
        return f"{title}：还没有一程。"
    lines = [f"{title}：{summary['count']} 程"]
    for r in rows:
        start, end = r.get("start_city") or "?", r.get("end_city") or "?"
        via = f"（路过 {r['cities_passed'] - 1} 座）" if (r.get("cities_passed") or 0) > 1 else ""
        fast = f"最快{'约 ' if r.get('max_is_average') else ''}{round(float(r['max_kmh']))}" if isinstance(r.get("max_kmh"), (int, float)) else ""
        tags = [t for t in (r.get("vehicle"), "回家" if r.get("homeward") else "", "按了到了" if r.get("ended_by") == "button" else "") if t]
        lines.append(f"  {r['date']}  {_clock(r.get('since'))}–{_clock(r.get('ended_at'))}  {start}→{end}{via}  "
                     f"{round(float(r.get('km') or 0))} 公里  {r.get('minutes') or 0} 分钟  {fast}  {' '.join(tags)}".rstrip())
    fastest = summary["fastest"]
    fast_text = (f"最快{'约 ' if fastest.get('average') else ''}{fastest['kmh']} km/h"
                 f"{'（' + fastest['vehicle'] + '，' + fastest['date'] + '）' if fastest.get('vehicle') else '（' + fastest['date'] + '）'}"
                 if fastest else "")
    by = "、".join(f"{k} {v} 次" for k, v in sorted(summary["by_vehicle"].items(), key=lambda kv: -kv[1]))
    hours = summary["minutes"] // 60
    lines.append(f"一共 {summary['km']:,.0f} 公里，{hours} 小时 {summary['minutes'] % 60} 分；{by}；回家 {summary['homeward']} 次"
                 + (f"；{fast_text}" if fast_text else "") + "。")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--file")
    ap.add_argument("--year", type=int)
    ap.add_argument("--month", help="YYYY-MM")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    mod = ctx.load_formatter(trips=a.file)
    records = mod.load_trips()
    summary = mod.trips_summary(records, a.year, a.month)
    if a.json:
        print(json.dumps(summary, ensure_ascii=False))
        return 0
    title = a.month or (str(a.year) + " 年" if a.year else "到现在为止")
    print(render(summary, title))
    return 0


if __name__ == "__main__":
    sys.exit(main())
