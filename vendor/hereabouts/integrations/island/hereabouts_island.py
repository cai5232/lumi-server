#!/usr/bin/env python3
"""Put where she is on her lock screen: one short line for an island-awake style Live Activity.

island-awake (https://github.com/Minkuuuuuuu/island-awake) is a free-Apple-ID App whose Dynamic Island
and lock-screen card show whatever its server last said: ``{"state": "<sprite>", "line": "<≤30 chars>"}``.
This script reads the collector's ``latest.json`` every minute, writes that line, and POSTs it to the
server's ``/island`` whenever it changes. Standard library only; the collector itself is never touched.

    python3 integrations/island/hereabouts_island.py --print                     # just show the line
    python3 integrations/island/hereabouts_island.py --url http://127.0.0.1:8787/island --once
    python3 integrations/island/hereabouts_island.py --url http://127.0.0.1:8787/island   # loop, every 60 s

The line obeys ``reveal`` in config.json exactly like the [位置] line does: under "spot" no city, district,
road number or coordinate ever reaches the island. Logs name only what kind of thing happened, never the
place or the line itself (use --print when you want to read it).
"""
from __future__ import annotations

import argparse
import datetime as dt
import importlib.util
import json
import os
import sys
import time
from pathlib import Path
from typing import Any
from urllib import error, request

HERE = Path(__file__).resolve().parent
PLUGIN_FILE = HERE.parent / "hermes-plugin" / "hereabouts_location" / "__init__.py"

MAX_LINE = 30                       # IslandAttributes.ContentState.line is cut to 30 characters on the phone
STALE_SECONDS = 15 * 60             # older than this the island stops claiming to know where she is
ARRIVED_SECONDS = 10 * 60           # how long 「到了」 stays on the island after she pressed it
WEATHER_FRESH_SECONDS = 2 * 3600
LOW_BATTERY = 0.2
SEP = " · "
TOKEN_ENV = "HEREABOUTS_ISLAND_TOKEN"


def _load_plugin():
    spec = importlib.util.spec_from_file_location("hereabouts_location_for_island", PLUGIN_FILE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()


# ── the line ────────────────────────────────────────────────────────────────

def _fits(parts: list[str], extra: str) -> bool:
    return len(SEP.join(parts + [extra])) <= MAX_LINE


def _weather_part(snapshot: dict, now: float) -> str | None:
    weather = snapshot.get("weather") if isinstance(snapshot.get("weather"), dict) else None
    if not weather or not weather.get("text"):
        return None
    if now - float(weather.get("fetched_at") or 0) > WEATHER_FRESH_SECONDS:
        return None
    temp = plugin._deg(weather.get("temp"))
    return f"{weather['text']} {temp}".strip()


def _battery_low(snapshot: dict, now: float) -> bool:
    battery = snapshot.get("battery") if isinstance(snapshot.get("battery"), dict) else None
    if not battery or not isinstance(battery.get("at"), (int, float)) or now - float(battery["at"]) > 3600:
        return False
    level = battery.get("level")
    return isinstance(level, (int, float)) and level < LOW_BATTERY and battery.get("charging") is not True


def _vehicle(travel: dict) -> str:
    return {"高铁": "高铁", "车": "车上", "飞机": "飞机"}.get(str(travel.get("vehicle") or ""), "")


def _trip_head(travel: dict, spot_only: bool) -> list[str]:
    """在路上 / 回家路上, the vehicle, and (exact tier only) the city just left."""
    parts = ["回家路上" if travel.get("homeward") else "在路上"]
    vehicle = _vehicle(travel)
    if vehicle:
        parts.append(vehicle)
    home_km = travel.get("home_km")
    if travel.get("homeward") and isinstance(home_km, (int, float)) and home_km >= 1:
        parts.append(f"离家约 {round(float(home_km))} 公里")
    elif spot_only:
        route = travel.get("route") if isinstance(travel.get("route"), list) else []
        cities = [s for s in route if isinstance(s, dict) and s.get("city")]
        if len(cities) > 1:
            parts.append(f"已过 {len(cities) - 1} 座城")
    elif travel.get("left_city"):
        parts.append(f"刚过{travel['left_city']}")
    elif travel.get("start_city"):
        parts.append(f"从{travel['start_city']}出发")
    return parts


def _arrived_head(travel: dict, now: float) -> list[str] | None:
    """Right after she pressed 「到了」: say so for a few minutes, 到家 when the trip ended at home."""
    if travel.get("ended_by") != "button" or not isinstance(travel.get("ended_at"), (int, float)):
        return None
    if now - float(travel["ended_at"]) > ARRIVED_SECONDS:
        return None
    end_home_km = travel.get("end_home_km")
    at_home = isinstance(end_home_km, (int, float)) and end_home_km < 1
    return ["到家了 ♡" if at_home else "到了 ♡"]


def _here_head(snapshot: dict, places: list, reveal: str) -> list[str]:
    """Where she is standing: a named place first, else the smallest map name, else just 在附近."""
    names = plugin.place_names(snapshot, places)
    if names:
        return ["在" + "".join(f"『{n}』" for n in names[:2]) + "附近"]
    addr = snapshot.get("address") if isinstance(snapshot.get("address"), dict) else {}
    lat, lon = float(snapshot["latitude"]), float(snapshot["longitude"])
    # the smallest name is short enough for the island under both tiers; it is also all "spot" may say
    spot = plugin._near(snapshot, addr, lat, lon, plugin.REVEAL_SPOT, plugin.ADDRESS_REUSE_M)
    if spot:
        return [f"在 {spot} 附近"]
    if reveal != plugin.REVEAL_SPOT and addr.get("district"):
        return [f"在{addr['district']}"]
    return ["在附近"]


def island_line(config: Any, snapshot: Any, now: float, places: list | None = None) -> str | None:
    """The island's line for this minute, ≤ 30 characters, or None when location is off / unknown / too old.

    None means "leave the island alone": the caller decides whether to fall back to an idle line."""
    snap = plugin.current(config, snapshot)
    if not snap:
        return None
    if now - float(snap["sampled_at"]) > STALE_SECONDS:
        return None
    reveal = plugin.reveal_level(config)
    spot_only = reveal == plugin.REVEAL_SPOT
    travel = snap.get("travel") if isinstance(snap.get("travel"), dict) else {}
    if travel.get("active"):
        parts = _trip_head(travel, spot_only)
    else:
        parts = _arrived_head(travel, now) or _here_head(snap, places or [], reveal)
    if _battery_low(snap, now) and _fits(parts, "电量低"):
        parts.append("电量低")
    weather = _weather_part(snap, now)
    if weather and _fits(parts, weather):
        parts.append(weather)
    line = SEP.join(parts)
    return line[:MAX_LINE]


# ── talking to the island's server ──────────────────────────────────────────

def post_island(url: str, line: str, state: str | None = None, token: str | None = None, timeout: float = 5.0) -> None:
    body: dict[str, Any] = {"line": line}
    if state:
        body["state"] = state
    data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = request.Request(url, data=data, method="POST", headers={"Content-Type": "application/json; charset=utf-8"})
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with request.urlopen(req, timeout=timeout) as resp:
        resp.read()


class Bridge:
    """Remembers what the island was last told, so a line is posted once, when it changes."""

    def __init__(self, url: str, state: str | None, idle_line: str | None, token: str | None, log=print):
        self.url, self.state, self.idle_line, self.token, self.log = url, state, idle_line, token, log
        self.last: str | None = None

    def tick(self, config: Any, snapshot: Any, now: float, places: list) -> str | None:
        """Decide this minute's line and post it if it differs from the last one. Returns what was posted."""
        line = island_line(config, snapshot, now, places)
        if line is None:
            line = self.idle_line          # location off / stale: the idle line if there is one, else nothing
        if not line or line == self.last:
            return None
        try:
            post_island(self.url, line, self.state, self.token)
        except (error.URLError, OSError, ValueError) as exc:
            self.log(f"{_stamp(now)} island_post_failed {type(exc).__name__}")
            return None
        self.last = line
        self.log(f"{_stamp(now)} island_posted chars={len(line)}")
        return line


def _stamp(now: float) -> str:
    return dt.datetime.fromtimestamp(now, plugin.SH).strftime("%H:%M")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Write where she is onto an island-awake lock-screen card.")
    ap.add_argument("--url", help="the island server's /island endpoint, e.g. http://127.0.0.1:8787/island")
    ap.add_argument("--state", help="a sprite name to send along with the line (default: leave the server's)")
    ap.add_argument("--idle-line", help="what to post when location is off or too old (default: post nothing)")
    ap.add_argument("--token", help=f"bearer token for the server, or set ${TOKEN_ENV}")
    ap.add_argument("--every", type=float, default=60.0, help="seconds between reads in loop mode (default 60)")
    ap.add_argument("--once", action="store_true", help="read and post one time, then exit")
    ap.add_argument("--print", dest="show", action="store_true", help="print this minute's line and exit, post nothing")
    ap.add_argument("--config", type=Path, default=plugin.CONFIG)
    ap.add_argument("--latest", type=Path, default=plugin.LATEST)
    ap.add_argument("--places", type=Path, default=plugin.PLACES)
    args = ap.parse_args(argv)

    def read():
        return plugin._load(args.config), plugin._load(args.latest), plugin.load_places(args.places)

    if args.show:
        config, snapshot, places = read()
        line = island_line(config, snapshot, time.time(), places)
        print(line if line is not None else "(位置关着、还没有样本，或者太旧了：这一分钟不碰岛)")
        return 0
    if not args.url:
        ap.error("--url is required unless --print")
    bridge = Bridge(args.url, args.state, args.idle_line, args.token or os.environ.get(TOKEN_ENV))
    while True:
        config, snapshot, places = read()
        bridge.tick(config, snapshot, time.time(), places)
        if args.once:
            return 0
        time.sleep(max(5.0, args.every))


if __name__ == "__main__":
    sys.exit(main())
