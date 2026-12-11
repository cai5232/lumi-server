#!/usr/bin/env python3
"""梗雷达命令行工具。"""
import argparse
import json
import os
import sqlite3
import sys

from common import DB_FILE, SEED_FILE, db, import_seed, lookup, save_meme


def show(row):
    aliases = "、".join(json.loads(row["aliases"] or "[]"))
    print(f"#{row['id']} {row['name']}" + (f"（{aliases}）" if aliases else "")
          + f" [{row['added_by']} {row['added_at'][:10]}]\n  {row['meaning']}\n  出处：{row['origin']}")
    if row["example"]:
        print(f"  例句：{row['example']}")


def build_parser():
    parser = argparse.ArgumentParser(
        description="本地梗库：查询、联网查梗、手动添加和导入种子库。"
    )
    commands = parser.add_subparsers(dest="command")
    commands.add_parser("init", help="初始化数据库；新库自动导入种子梗")
    find = commands.add_parser("find", help="搜索本地梗库")
    find.add_argument("keyword", help="名称、别名或释义关键词")
    commands.add_parser("list", help="列出全部梗")
    lookup_parser = commands.add_parser("lookup", help="联网查证一个说法，是梗则入库")
    lookup_parser.add_argument("term", help="要查询的说法")
    lookup_parser.add_argument("hint", nargs="?", default="", help="可选线索")
    add = commands.add_parser("add", help="不联网，直接添加或更新一条梗")
    add.add_argument("name", help="梗名")
    add.add_argument("meaning", help="意思和用法")
    add.add_argument("origin", help="出处")
    add.add_argument("example", nargs="?", default="", help="可选例句")
    add.add_argument("aliases", nargs="?", default="", help="可选别名，用 | 分隔")
    seed = commands.add_parser("import-seed", help="导入种子库，同名条目跳过")
    seed.add_argument("path", nargs="?", help="可选 JSON 路径，默认读取 MEME_SEED_PATH")
    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)
    if not args.command:
        build_parser().print_help()
        return 0

    conn = db()
    try:
        if args.command == "init":
            count = conn.execute("SELECT COUNT(*) FROM memes").fetchone()[0]
            print(f"数据库已就绪：{DB_FILE}\n当前共 {count} 条梗。")
        elif args.command == "find":
            query = f"%{args.keyword}%"
            rows = conn.execute(
                "SELECT * FROM memes WHERE name LIKE ? OR aliases LIKE ? OR meaning LIKE ?",
                (query, query, query),
            ).fetchall()
            for row in rows:
                show(row)
            if not rows:
                print("库里没有")
        elif args.command == "list":
            for row in conn.execute("SELECT * FROM memes ORDER BY id"):
                show(row)
        elif args.command == "lookup":
            info, usage = lookup(args.term, args.hint)
            print(json.dumps(info, ensure_ascii=False, indent=2))
            print("\n模型用量：", json.dumps(usage, ensure_ascii=False))
            if info and info.get("is_meme") and info.get("name"):
                print("已入库 #", save_meme(conn, info, "manual"))
            else:
                print("判断不是梗，没入库；确定是的话可用 add 手动添加")
        elif args.command == "add":
            info = {
                "name": args.name,
                "meaning": args.meaning,
                "origin": args.origin,
                "example": args.example,
                "aliases": [alias.strip() for alias in args.aliases.split("|") if alias.strip()],
            }
            print("已入库 #", save_meme(conn, info, "manual"))
        elif args.command == "import-seed":
            path = os.path.abspath(args.path) if args.path else SEED_FILE
            imported, skipped = import_seed(conn, path)
            print(f"种子导入完成：新增 {imported} 条，跳过同名 {skipped} 条。")
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (RuntimeError, ValueError, OSError, sqlite3.Error, json.JSONDecodeError) as exc:
        print(f"错误：{exc}", file=sys.stderr)
        sys.exit(1)
