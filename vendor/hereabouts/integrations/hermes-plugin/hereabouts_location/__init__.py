"""The owner's latest location as current-turn context: a [位置] line built from the collector's latest.json."""
from __future__ import annotations

import datetime as dt
import json
import math
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

CONFIG = Path("/etc/hereabouts/config.json")
LATEST = Path("/var/lib/hereabouts/latest.json")
PLACES = Path("/etc/hereabouts/places.json")
TRIPS = Path("/var/lib/hereabouts/trips.jsonl")   # the collector's 里程账, one JSON line per finished trip
TRIP_LINE_AFTER_SECONDS = 10 * 60                 # how long after 「到了」 the [里程] line still shows
FRESH_SECONDS = 300
GOOD_ACCURACY_M = 100
WEATHER_FRESH_SECONDS = 2 * 3600  # a sky reading older than this is not worth telling
ADDRESS_REUSE_M = 100
TRAVEL_ADDRESS_REUSE_M = 5000  # on the road the address is from the last minute's point, kilometres back
SH = ZoneInfo("Asia/Shanghai")
CRS_LABEL = {"wgs84": "WGS-84", "gcj02": "GCJ-02"}
# ``reveal`` in config.json: "exact" (default) hands the model everything the collector knows; "spot" hands it
# only the smallest named place (楼栋 / 小区 / a shop / a street) — never province, city, district, house
# number or coordinates, no city names on the road, no city in the weather. Anything unrecognised counts as
# "spot": a typo must fail towards saying less.
REVEAL_EXACT, REVEAL_SPOT = "exact", "spot"
NO_SPOT = "附近没有叫得出名字的地方"


def reveal_level(config: Any) -> str:
    value = config.get("reveal") if isinstance(config, dict) else None
    return REVEAL_EXACT if value in (None, "", REVEAL_EXACT) else REVEAL_SPOT


def public_snapshot(snapshot: dict | None, reveal: str) -> dict | None:
    """The snapshot as it may leave the machine for this reveal level (what /latest and --json hand out).

    "exact" returns it unchanged; "spot" strips coordinates, the full address, every city name and the weather's
    city, keeping the small place, the times, the error, the battery, the sky and the road state."""
    if not snapshot or reveal == REVEAL_EXACT:
        return snapshot
    out = {k: v for k, v in snapshot.items()
           if k not in ("latitude", "longitude", "address", "weather", "travel", "source_crs")}
    addr = snapshot.get("address") if isinstance(snapshot.get("address"), dict) else {}
    out["address"] = {"spot": addr.get("spot")}
    weather = snapshot.get("weather")
    if isinstance(weather, dict):
        out["weather"] = {k: v for k, v in weather.items() if k != "city"}
    travel = snapshot.get("travel")
    if isinstance(travel, dict):
        out["travel"] = {k: v for k, v in travel.items()
                         if k not in ("start_city", "entered_city", "left_city", "route", "end_city", "end_text")}
        # ``entered_at`` stays, so a front end can still say 「途经另一座城市」 when it changes; this is how
        # many cities the trip has crossed so far, without their names.
        route = travel.get("route") if isinstance(travel.get("route"), list) else []
        names = [s.get("city") for s in route if isinstance(s, dict) and isinstance(s.get("city"), str) and s.get("city")]
        out["travel"]["cities_passed"] = max(0, len(names) - 1)
    return out


def _load(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _distance_m(lat1, lon1, lat2, lon2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 2 * 6371008.8 * math.asin(min(1.0, math.sqrt(a)))


def current(config: Any, snapshot: Any) -> dict | None:
    """The snapshot when location is on and it belongs to this generation/device, else None.

    Returns ``{}`` when switched on but no usable sample of this generation exists yet.
    """
    if not isinstance(config, dict) or config.get("enabled") is not True:
        return None
    if (not isinstance(snapshot, dict) or snapshot.get("generation") != config.get("generation")
            or snapshot.get("device_id") != config.get("device_id")
            or snapshot.get("source_crs") != config.get("source_crs")
            or not isinstance(snapshot.get("sampled_at"), (int, float))):
        return {}
    return snapshot


def load_places(path: Path | None = None) -> list:
    """Her named places (name + centre + radius); unreadable or malformed entries are ignored."""
    data = _load(path or PLACES)
    items = data.get("places") if isinstance(data, dict) else None
    return [p for p in items if isinstance(p, dict) and isinstance(p.get("name"), str)
            and all(isinstance(p.get(k), (int, float)) for k in ("lat", "lon", "radius_m"))] \
        if isinstance(items, list) else []


def place_names(snapshot: dict, places: list) -> list:
    """Names of saved places this fix lies inside; a fix whose error exceeds a place's radius never names it."""
    acc = float(snapshot.get("accuracy_m") or 0)
    lat, lon = float(snapshot["latitude"]), float(snapshot["longitude"])
    return [p["name"] for p in places if p.get("crs") == snapshot.get("source_crs") and acc <= p["radius_m"]
            and _distance_m(p["lat"], p["lon"], lat, lon) <= p["radius_m"]]


def _when(ts: float, now: float) -> str:
    moment = dt.datetime.fromtimestamp(ts, SH)
    today = dt.datetime.fromtimestamp(now, SH).date()
    return moment.strftime("%H:%M" if moment.date() == today else "%m月%d日 %H:%M")


def _near(snapshot: dict, addr: dict, lat: float, lon: float, reveal: str, max_m: float) -> str | None:
    """The address words for this fix: the full text, or under "spot" only the smallest named place."""
    if addr.get("crs") != snapshot.get("source_crs") or not all(isinstance(addr.get(k), (int, float)) for k in ("lat", "lon")):
        return None
    if _distance_m(addr["lat"], addr["lon"], lat, lon) > max_m:
        return None
    if reveal == REVEAL_SPOT:
        return str(addr["spot"])[:40] if addr.get("spot") else None
    return str(addr["text"])[:200] if addr.get("text") else None


def format_location(snapshot: dict | None, now: float, places: list | None = None, reveal: str = REVEAL_EXACT) -> str:
    if snapshot is None:
        return ""
    if not snapshot:
        return "[位置] 当前位置暂不可用。"
    spot_only = reveal == REVEAL_SPOT
    lat, lon = float(snapshot["latitude"]), float(snapshot["longitude"])
    crs = CRS_LABEL.get(snapshot.get("source_crs"), str(snapshot.get("source_crs")))
    coords = f"{lat:.6f},{lon:.6f}（{crs}）"
    addr = snapshot.get("address") if isinstance(snapshot.get("address"), dict) else {}
    near = _near(snapshot, addr, lat, lon, reveal, ADDRESS_REUSE_M)
    when = _when(float(snapshot["sampled_at"]), now)
    if now - float(snapshot["sampled_at"]) > FRESH_SECONDS:
        last = near or (NO_SPOT if spot_only else coords)
        return f"[位置] 最后已知：{last}；设备定位：{when}，已超过 5 分钟，不能据此判断现在仍在这里。"
    accuracy = float(snapshot.get("accuracy_m") or 0)
    travel = snapshot.get("travel") if isinstance(snapshot.get("travel"), dict) else None
    if travel and travel.get("active"):
        return _format_travel(snapshot, travel, addr, lat, lon, when, accuracy, now, reveal)
    head = f"附近：{near}" if near else (NO_SPOT if spot_only else "地址未更新")
    names = place_names(snapshot, places or [])
    if len(names) == 1:
        head += f"；常用地点：「{names[0]}」附近"
    elif names:
        head += "；常用地点：" + "".join(f"「{n}」" for n in names) + "都在附近，分不清是哪个"
    text = f"[位置] {head}；" + ("" if spot_only else f"坐标：{coords}；") + f"设备定位：{when}；误差约{round(accuracy)}米"
    # Battery level and charging status (only when fresh, within 1 hour)
    battery = snapshot.get("battery") if isinstance(snapshot.get("battery"), dict) else None
    if battery and isinstance(battery.get("at"), (int, float)) and now - float(battery["at"]) <= 3600:
        level = battery.get("level")
        if isinstance(level, (int, float)):
            level_pct = round(level * 100)
            text += f"；电量 {level_pct}%"
            if battery.get("charging") is True:
                text += "（充电中）"
    text += "。"
    if accuracy > GOOD_ACCURACY_M:
        text = text[:-1] + "，误差较大，不可靠。"
    return text


def _battery_part(snapshot: dict, now: float) -> str:
    battery = snapshot.get("battery") if isinstance(snapshot.get("battery"), dict) else None
    if not (battery and isinstance(battery.get("at"), (int, float)) and now - float(battery["at"]) <= 3600):
        return ""
    level = battery.get("level")
    if not isinstance(level, (int, float)):
        return ""
    return f"；电量 {round(level * 100)}%" + ("（充电中）" if battery.get("charging") is True else "")


def _format_travel(snapshot: dict, travel: dict, addr: dict, lat: float, lon: float, when: str,
                   accuracy: float, now: float, reveal: str = REVEAL_EXACT) -> str:
    """在路上 (travel mode): where they are, how fast and which way, the city just left, when.
    On the road the address may be a few kilometres behind the fix and still worth naming.
    Under "spot" the cities stay out: only the departure time marks where the trip began."""
    spot_only = reveal == REVEAL_SPOT
    near = _near(snapshot, addr, lat, lon, reveal, TRAVEL_ADDRESS_REUSE_M)
    # The collector also guesses the vehicle, keeps the cities passed and notices the ride home.
    vehicle = {"高铁": "高铁", "车": "大巴或普铁", "飞机": "飞机"}.get(str(travel.get("vehicle") or ""), "")
    homeward = bool(travel.get("homeward"))
    parts = [("回家路上" if homeward else "在路上") + ("（手动开启）" if travel.get("mode") == "manual" else "")
             + (f"，坐的是{vehicle}" if vehicle else ""),
             f"附近：{near}" if near else (NO_SPOT if spot_only else "地址未更新")]
    speed = travel.get("speed_kmh")
    if isinstance(speed, (int, float)) and isinstance(travel.get("speed_at"), (int, float)) \
            and now - float(travel["speed_at"]) <= FRESH_SECONDS:
        pace = f"约 {round(float(speed))} km/h" if speed >= 1 else "暂时停着"
        if speed >= 1 and travel.get("heading"):
            pace += f" 往{travel['heading']}"
        parts.append(pace)
    route = travel.get("route") if isinstance(travel.get("route"), list) else []
    cities = [s.get("city") for s in route if isinstance(s, dict) and isinstance(s.get("city"), str) and s.get("city")]
    if spot_only:
        # Her 11-29 rule for this tier: no city is ever named, but crossing into another one is still news.
        if isinstance(travel.get("since"), (int, float)):
            parts.append(f"{_when(float(travel['since']), now)} 出发")
        if travel.get("left_city") and isinstance(travel.get("entered_at"), (int, float)):
            parts.append(f"{_when(float(travel['entered_at']), now)} 途经另一座城市")
        if len(cities) > 2:
            parts.append(f"一路已经过 {len(cities) - 1} 座城市")
    elif travel.get("left_city") and isinstance(travel.get("entered_at"), (int, float)):
        parts.append(f"刚过{travel['left_city']}（{_when(float(travel['entered_at']), now)} 进{travel.get('entered_city') or '下一个市'}）")
    elif travel.get("start_city"):
        parts.append(f"从{travel['start_city']}出发")
    if len(cities) > 2 and not spot_only:
        parts.append("一路经过" + "、".join(cities[1:-1]))
    home_km = travel.get("home_km")
    if homeward and isinstance(home_km, (int, float)) and home_km >= 1:
        parts.append(f"离家还有约 {round(float(home_km))} 公里")
    parts.append(f"设备定位：{when}；误差约{round(accuracy)}米")
    return "[位置] " + "；".join(parts) + _battery_part(snapshot, now) + "。"


def _deg(value: Any) -> str:
    try:
        return f"{round(float(value))}°"
    except (TypeError, ValueError):
        return ""


def format_weather(snapshot: dict | None, now: float, reveal: str = REVEAL_EXACT) -> str:
    """The sky over the district, from the collector's weather reading beside the address. Empty when there
    is none or it is hours old. Under "spot" the city is not named: it is just the sky overhead."""
    weather = snapshot.get("weather") if isinstance(snapshot, dict) else None
    if not isinstance(weather, dict) or not weather.get("text"):
        return ""
    fetched = float(weather.get("fetched_at") or 0)
    if now - fetched > WEATHER_FRESH_SECONDS:
        return ""
    where = "头顶" if reveal == REVEAL_SPOT else (weather.get("city") or "那边")
    parts = [f"{where} {weather['text']}"]
    temp = _deg(weather.get("temp"))
    if temp:
        parts[0] += f" {temp}"
    if weather.get("humidity") is not None:
        parts.append(f"湿度{round(float(weather['humidity']))}%")
    if weather.get("wind_dir") and weather.get("wind_power"):
        parts.append(f"{weather['wind_dir']}风{weather['wind_power']}级")
    days = [d for d in (weather.get("days") or []) if isinstance(d, dict)]
    today = dt.datetime.fromtimestamp(now, SH).date().isoformat()
    for d in days[:2]:
        label = "今天" if d.get("date") == today else "明天" if d.get("date") == (dt.date.fromisoformat(today) + dt.timedelta(days=1)).isoformat() else d.get("date", "")[5:]
        sky = d.get("day", "") if d.get("day") == d.get("night") else f"{d.get('day', '')}转{d.get('night', '')}"
        parts.append(f"{label}{sky} {_deg(d.get('high'))}/{_deg(d.get('low'))}")
    reported = weather.get("reported_at")
    tail = f"（{_when(float(reported), now)} 实况）" if isinstance(reported, (int, float)) else ""
    return "[天气] " + "；".join(parts) + "。" + tail


def load_trips(path: Path | None = None) -> list[dict]:
    """The ledger lines, oldest first; unreadable lines are skipped."""
    try:
        text = Path(path or TRIPS).read_text(encoding="utf-8")
    except OSError:
        return []
    out = []
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if isinstance(rec, dict) and isinstance(rec.get("date"), str):
            out.append(rec)
    return out


def trips_summary(records: list[dict], year: int | str | None = None, month: str | None = None) -> dict:
    """Count, kilometres, minutes, the fastest trip, trips per vehicle and homeward rides for a year or a month
    (``month`` as "YYYY-MM")."""
    prefix = month or (str(year) if year is not None else "")
    rows = [r for r in records if r.get("date", "").startswith(prefix)]
    km = sum(float(r.get("km") or 0) for r in rows)
    minutes = sum(int(r.get("minutes") or 0) for r in rows)
    fastest = None
    for r in rows:
        v = r.get("max_kmh")
        if isinstance(v, (int, float)) and (fastest is None or v > fastest["kmh"]):
            fastest = {"kmh": round(float(v)), "vehicle": r.get("vehicle"), "date": r.get("date"),
                       "average": bool(r.get("max_is_average"))}
    by_vehicle: dict[str, int] = {}
    for r in rows:
        key = r.get("vehicle") or "其他"
        by_vehicle[key] = by_vehicle.get(key, 0) + 1
    return {"count": len(rows), "km": round(km, 1), "minutes": minutes, "fastest": fastest,
            "by_vehicle": by_vehicle, "homeward": sum(1 for r in rows if r.get("homeward")), "rows": rows}


def _fastest_text(fastest: dict | None) -> str:
    if not fastest:
        return ""
    about = "约 " if fastest.get("average") else ""
    who = f"（{fastest['vehicle']}）" if fastest.get("vehicle") else ""
    return f"最快{about}{fastest['kmh']} km/h{who}"


def format_trips(snapshot: dict | None, now: float, records: list[dict] | None = None) -> str:
    """The [里程] line: while a trip is on, and for a few minutes after 「到了」. Nothing the rest of the time.
    Only numbers — no city is named, so it reads the same under every reveal level."""
    travel = snapshot.get("travel") if isinstance(snapshot, dict) and isinstance(snapshot.get("travel"), dict) else None
    if not travel:
        return ""
    records = load_trips() if records is None else records
    year = dt.datetime.fromtimestamp(now, SH).year
    total = trips_summary(records, year)
    vehicle = travel.get("vehicle")
    if travel.get("active"):
        n = total["count"] + 1
        nth_vehicle = f"、第 {total['by_vehicle'].get(vehicle, 0) + 1} 次{vehicle}" if vehicle else ""
        parts = [f"今年第 {n} 程{nth_vehicle}"]
        km_now = travel.get("km")
        if isinstance(km_now, (int, float)) and km_now >= 1:
            parts.append(f"本程已约 {round(float(km_now))} 公里")
        if total["count"]:
            parts.append(f"之前一共陪你跑了 {total['km']:,.0f} 公里")
            fast = _fastest_text(total["fastest"])
            if fast:
                parts.append(fast)
        return "[里程] " + "；".join(parts) + "。"
    ended = travel.get("ended_at")
    if not isinstance(ended, (int, float)) or now - float(ended) > TRIP_LINE_AFTER_SECONDS or not total["count"]:
        return ""
    last = total["rows"][-1]
    if not isinstance(last.get("ended_at"), (int, float)) or abs(float(last["ended_at"]) - float(ended)) > 1:
        return ""  # the ledger has not seen this trip (a quiet false start is not written)
    parts = [f"这一程约 {round(float(last.get('km') or 0))} 公里"]
    if last.get("minutes"):
        parts[0] += f"、{last['minutes']} 分钟"
    nth_vehicle = f"、第 {total['by_vehicle'].get(vehicle, 0)} 次{vehicle}" if vehicle else ""
    parts.append(f"今年第 {total['count']} 程{nth_vehicle}")
    parts.append(f"一共陪你跑了 {total['km']:,.0f} 公里")
    fast = _fastest_text(total["fastest"])
    if fast:
        parts.append(fast)
    return "[里程] " + "；".join(parts) + "。"


def _allowed(value: Any, env_name: str) -> bool:
    """Gate by an optional comma-separated allow-list in the environment (e.g. HEREABOUTS_PLATFORMS=telegram,qqbot).
    Unset or empty means every value passes."""
    import os
    allow = {x.strip().lower() for x in os.environ.get(env_name, "").split(",") if x.strip()}
    if not allow:
        return True
    return str(getattr(value, "value", value) or "").lower() in allow


def pre_llm_call(*_args: Any, platform: Any = None, app_lane: Any = None, **_kwargs: Any) -> dict | None:
    """Hermes ``pre_llm_call`` hook: prepend the [位置] (and [天气]) line to this turn's context.

    Every platform and lane by default; narrow with HEREABOUTS_PLATFORMS / HEREABOUTS_LANES."""
    if not _allowed(platform, "HEREABOUTS_PLATFORMS") or not _allowed(app_lane, "HEREABOUTS_LANES"):
        return None
    import time
    now = time.time()
    config = _load(CONFIG)
    snapshot = current(config, _load(LATEST))
    reveal = reveal_level(config)
    text = format_location(snapshot, now, load_places(), reveal)
    sky = format_weather(snapshot, now, reveal)
    ledger = format_trips(snapshot, now)
    text = "\n".join(part for part in (text, sky, ledger) if part)
    return {"context": text} if text else None


def register(ctx: Any) -> None:
    ctx.register_hook("pre_llm_call", pre_llm_call)


__all__ = ["register", "pre_llm_call", "format_location", "format_weather", "format_trips", "current", "load_places",
           "place_names", "reveal_level", "public_snapshot", "load_trips", "trips_summary"]
