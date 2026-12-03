"""里程账: kilometres add up while on the road, a finished trip becomes one line, the [里程] line and trips.py read it."""
import contextlib
import io
import json
import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import collector  # noqa: E402
import context  # noqa: E402
import trips  # noqa: E402


def _config():
    return {"generation": 1, "device_id": "d", "source_crs": "wgs84", "enabled_since": 0}


def _fix(ts, lat=23.15, lon=113.33, acc=10.0):
    return {"latitude": lat, "longitude": lon, "horizontalAccuracy": acc, "timeStamp": ts}


def _geocode(lat, lon, crs):
    city = "广州市" if lat < 23.5 else "清远市" if lat < 24.0 else "韶关市"
    _geocode.last_adcode, _geocode.last_district, _geocode.last_city, _geocode.last_spot = None, None, city, None
    return f"广东省{city}某区某路"


def ride(snap, t0, minutes, lat0=23.15, step=0.045, acc=10.0, switch=None, gap=60):
    """Advance ``minutes`` polls, each ``step`` degrees further north (0.045° ≈ 5 km)."""
    t = t0
    for i in range(1, minutes + 1):
        t = t0 + gap * i
        lat = lat0 + step * i
        snap = collector.poll_once(_config(), snap, t, lambda: _fix(t - 1, lat=lat, acc=acc), _geocode, None,
                                   travel_switch=switch)
    return snap, t


def start_trip():
    snap = collector.poll_once(_config(), None, 1000.0, lambda: _fix(999.0), _geocode, None)
    snap, t = ride(snap, 1000.0, 2)
    assert snap["travel"]["active"]
    return snap, t


class Kilometres(unittest.TestCase):
    def test_legs_add_up_only_while_on_the_road(self):
        snap, t = start_trip()
        self.assertEqual(snap["travel"]["km"], 0.0)  # the trip starts at this fix
        snap, t = ride(snap, t, 4, lat0=23.15 + 0.09)
        self.assertAlmostEqual(snap["travel"]["km"], 4 * 5.0, delta=0.6)
        # standing still inside the error radii adds nothing
        before = snap["travel"]["km"]
        snap, t = ride(snap, t, 2, lat0=23.15 + 0.27, step=0.0)
        self.assertEqual(snap["travel"]["km"], before)

    def test_a_silence_is_bridged_straight(self):
        snap, t = start_trip()
        # eleven minutes without a point (a tunnel), then 15 km further: speed says nothing, the ledger adds the line
        snap, t = ride(snap, t, 1, lat0=23.15 + 0.09 + 0.135 - 0.045, gap=660)
        self.assertNotIn("km", {}) ; self.assertAlmostEqual(snap["travel"]["km"], 15.0, delta=0.6)
        self.assertTrue(snap["travel"]["active"])

    def test_a_landing_adds_the_flight(self):
        snap = collector.poll_once(_config(), None, 1000.0, lambda: _fix(999.0), _geocode, None)
        far = 1000.0 + 2 * 3600
        snap = collector.poll_once(_config(), snap, far, lambda: _fix(far - 1, lat=31.2, lon=121.5), _geocode, None)
        self.assertTrue(snap["travel"]["active"])
        self.assertEqual(snap["travel"]["vehicle"], "飞机")
        self.assertAlmostEqual(snap["travel"]["km"], snap["travel"]["flight"]["km"], delta=0.2)
        self.assertGreater(snap["travel"]["km"], 1000)


class Ledger(unittest.TestCase):
    def test_trip_ended_and_record(self):
        snap, t = start_trip()
        snap, t = ride(snap, t, 6, lat0=23.15 + 0.09)
        prev = snap
        snap, t = ride(snap, t, 1, lat0=23.15 + 0.36, switch={"state": "arrived", "at": t + 1})
        self.assertFalse(snap["travel"]["active"])
        self.assertTrue(collector.trip_ended(prev, snap))
        self.assertFalse(collector.trip_ended(snap, snap))
        self.assertFalse(collector.trip_ended(None, snap))
        rec = collector.trip_record(snap["travel"])
        self.assertEqual(rec["ended_by"], "button")
        self.assertEqual(rec["start_city"], "广州市")
        self.assertEqual(rec["end_city"], "清远市")
        self.assertEqual(rec["cities"], ["广州市", "清远市"])
        self.assertEqual(rec["cities_passed"], 1)
        self.assertAlmostEqual(rec["km"], 35.0, delta=1.0)
        self.assertEqual(rec["vehicle"], "高铁")
        self.assertGreater(rec["max_kmh"], 250)
        self.assertFalse(rec["max_is_average"])
        self.assertEqual(rec["minutes"], 7)
        self.assertEqual(rec["date"], "1970-01-01")
        self.assertEqual(set(rec), {"date", "since", "ended_at", "ended_by", "mode", "minutes", "start_city", "end_city",
                                    "cities", "cities_passed", "km", "max_kmh", "max_is_average", "vehicle", "homeward",
                                    "end_home_km"})

    def test_quiet_false_start_is_not_written_but_a_short_button_trip_is(self):
        quiet = {"active": False, "ended_by": "still", "km": 0.4, "since": 1.0, "ended_at": 1900.0, "route": []}
        self.assertIsNone(collector.trip_record(quiet))
        self.assertIsNotNone(collector.trip_record(dict(quiet, km=1.2)))
        button = collector.trip_record(dict(quiet, ended_by="button"))
        self.assertEqual(button["km"], 0.4)
        self.assertEqual(button["minutes"], 32)

    def test_flight_top_speed_is_the_average_marked_as_such(self):
        travel = {"active": False, "ended_by": "still", "km": 1200.0, "since": 1.0, "ended_at": 9000.0, "route": [],
                  "vehicle": "飞机", "max_kmh": 60.0, "flight": {"km": 1190.0, "gap_s": 7200, "kmh": 595}}
        rec = collector.trip_record(travel)
        self.assertEqual(rec["max_kmh"], 595.0)
        self.assertTrue(rec["max_is_average"])

    def test_append_trip_is_append_only_and_private(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "trips.jsonl"
            collector.append_trip(path, {"date": "2026-11-29", "km": 1})
            collector.append_trip(path, {"date": "2026-11-30", "km": 2})
            lines = path.read_text(encoding="utf-8").splitlines()
            self.assertEqual([json.loads(x)["km"] for x in lines], [1, 2])
            # 0640 by design (the calendar service reads it through the group); never world-readable.
            self.assertEqual(stat.S_IMODE(os.stat(path).st_mode) & 0o007, 0)


SNAP = {"generation": 5, "device_id": "d", "source_crs": "wgs84", "latitude": 23.12, "longitude": 113.3,
        "accuracy_m": 18.0, "sampled_at": 0, "status": "ok", "address": {"text": "x", "crs": "wgs84", "lat": 23.12, "lon": 113.3}}
ROWS = [
    {"date": "2026-03-02", "since": 1, "ended_at": 2, "minutes": 95, "km": 140.2, "max_kmh": 303.1, "vehicle": "高铁",
     "homeward": False, "start_city": "广州市", "end_city": "深圳市", "cities": ["广州市", "东莞市", "深圳市"], "cities_passed": 2},
    {"date": "2026-07-14", "since": 1, "ended_at": 2, "minutes": 120, "km": 1180.0, "max_kmh": 595, "max_is_average": True,
     "vehicle": "飞机", "homeward": False, "start_city": "广州市", "end_city": "上海市", "cities": [], "cities_passed": 0},
    {"date": "2025-12-30", "since": 1, "ended_at": 2, "minutes": 40, "km": 30.0, "max_kmh": 88, "vehicle": "车",
     "homeward": True, "start_city": "a", "end_city": "b", "cities": [], "cities_passed": 0},
]


class Summary(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.d = Path(self.dir.name)
        (self.d / "trips.jsonl").write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in ROWS) + "\nnot json\n{}\n",
                                            encoding="utf-8")
        (self.d / "config.json").write_text(json.dumps({"enabled": True, "generation": 5, "device_id": "d", "source_crs": "wgs84"}))
        (self.d / "places.json").write_text('{"places": []}')
        self.mod = context.load_formatter(self.d / "config.json", self.d / "latest.json", self.d / "places.json",
                                          self.d / "trips.jsonl")

    def tearDown(self):
        self.dir.cleanup()

    def test_load_and_sum(self):
        recs = self.mod.load_trips()
        self.assertEqual(len(recs), 3)  # the bad lines are skipped
        year = self.mod.trips_summary(recs, 2026)
        self.assertEqual((year["count"], year["km"], year["minutes"], year["homeward"]), (2, 1320.2, 215, 0))
        self.assertEqual(year["fastest"], {"kmh": 595, "vehicle": "飞机", "date": "2026-07-14", "average": True})
        self.assertEqual(year["by_vehicle"], {"高铁": 1, "飞机": 1})
        self.assertEqual(self.mod.trips_summary(recs, month="2026-03")["count"], 1)
        self.assertEqual(self.mod.trips_summary(recs)["count"], 3)
        self.assertEqual(self.mod.trips_summary([], 2026)["fastest"], None)

    def test_the_line_while_on_the_road_and_after_the_button(self):
        now = 1_780_000_000.0  # 2026
        active = dict(SNAP, travel={"active": True, "vehicle": "高铁", "km": 42.4})
        line = self.mod.format_trips(active, now, self.mod.load_trips())
        self.assertEqual(line, "[里程] 今年第 3 程、第 2 次高铁；本程已约 42 公里；之前一共陪你跑了 1,320 公里；最快约 595 km/h（飞机）。")
        self.assertNotIn("广州", line)
        # ended by the button a minute ago and already in the ledger
        rows = self.mod.load_trips() + [{"date": "2026-11-29", "since": now - 3700, "ended_at": now - 60, "minutes": 61,
                                         "km": 118.6, "max_kmh": 287.4, "vehicle": "高铁", "homeward": True}]
        done = dict(SNAP, travel={"active": False, "ended_at": now - 60, "ended_by": "button", "vehicle": "高铁"})
        line = self.mod.format_trips(done, now, rows)
        self.assertEqual(line, "[里程] 这一程约 119 公里、61 分钟；今年第 3 程、第 2 次高铁；一共陪你跑了 1,439 公里；最快约 595 km/h（飞机）。")
        # not in the ledger (a quiet false start) or too long ago: nothing
        self.assertEqual(self.mod.format_trips(done, now, self.mod.load_trips()), "")
        self.assertEqual(self.mod.format_trips(done, now + 3600, rows), "")
        self.assertEqual(self.mod.format_trips(dict(SNAP, travel={"active": False}), now, rows), "")
        self.assertEqual(self.mod.format_trips(SNAP, now, rows), "")
        # the first trip ever, no ledger yet
        self.assertEqual(self.mod.format_trips(active, now, []), "[里程] 今年第 1 程、第 1 次高铁；本程已约 42 公里。")

    def test_context_build_carries_the_line(self):
        now = 1_780_000_000.0
        (self.d / "latest.json").write_text(json.dumps(dict(SNAP, sampled_at=now - 30,
                                                            travel={"active": True, "vehicle": "高铁", "km": 10.0, "since": now - 600})))
        out = context.build(self.mod, now)
        self.assertIn("\n[里程] 今年第 3 程、第 2 次高铁；本程已约 10 公里；", out["context"])

    def test_trips_cli(self):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            trips.main(["--file", str(self.d / "trips.jsonl"), "--year", "2026"])
        text = buf.getvalue()
        self.assertIn("2026 年：2 程", text)
        self.assertIn("广州市→深圳市（路过 1 座）  140 公里  95 分钟  最快303  高铁", text)
        self.assertIn("最快约 595", text)
        self.assertIn("一共 1,320 公里，3 小时 35 分；高铁 1 次、飞机 1 次；回家 0 次", text)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            trips.main(["--file", str(self.d / "trips.jsonl"), "--json", "--month", "2025-12"])
        self.assertEqual(json.loads(buf.getvalue())["count"], 1)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            trips.main(["--file", str(self.d / "none.jsonl")])
        self.assertIn("还没有一程", buf.getvalue())


class RunLoopWritesTheLedger(unittest.TestCase):
    def test_poll_sequence_through_the_same_gate_as_run(self):
        """What run() does per poll, replayed: the record lands once, on the poll the trip ends."""
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / collector.TRIPS_FILE
            snap, t = start_trip()
            written = 0
            prev = snap
            for lat0, switch in ((23.15 + 0.09, None), (23.15 + 0.135, None), (23.15 + 0.18, {"state": "arrived", "at": t + 200})):
                snap, t = ride(prev, t, 1, lat0=lat0, switch=switch)
                if collector.trip_ended(prev, snap):
                    rec = collector.trip_record(snap["travel"])
                    if rec:
                        collector.append_trip(path, rec)
                        written += 1
                prev = snap
            self.assertEqual(written, 1)
            self.assertEqual(len(path.read_text().splitlines()), 1)


if __name__ == "__main__":
    unittest.main()
