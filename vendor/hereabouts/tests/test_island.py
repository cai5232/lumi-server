"""The lock-screen line: ≤ 30 characters, same reveal rules as the [位置] line, posted once per change."""
import contextlib
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("hereabouts_island_test", ROOT / "integrations/island/hereabouts_island.py")
island = importlib.util.module_from_spec(spec)
spec.loader.exec_module(island)

NOW = 1_800_000_000.0
CFG = {"enabled": True, "generation": 5, "device_id": "d", "source_crs": "wgs84"}
SPOT_CFG = dict(CFG, reveal="spot")
PLACES = [{"id": "1", "name": "画室", "lat": 23.1235, "lon": 113.3, "crs": "wgs84", "radius_m": 60}]
HIERARCHY = ("广东", "广州", "榕南", "某某路", "103", "23.1", "113.3")


def snap(**over):
    base = {"generation": 5, "device_id": "d", "source_crs": "wgs84", "latitude": 23.123456, "longitude": 113.3,
            "accuracy_m": 18.4, "sampled_at": NOW - 40, "status": "ok",
            "address": {"text": "广东省广州市榕南区某某路103号桂花里", "district": "榕南区", "city": "广州市",
                        "spot": "桂花里 7栋", "lat": 23.1235, "lon": 113.3, "crs": "wgs84"},
            "weather": {"text": "多云", "temp": 19.2, "city": "广州市", "fetched_at": NOW - 600, "reported_at": NOW - 900},
            "battery": {"level": 0.72, "charging": False, "at": NOW - 40},
            "travel": {"active": False}}
    base.update(over)
    return base


def trip(**over):
    base = {"active": True, "mode": "auto", "since": NOW - 3000, "speed_kmh": 281.4, "heading": "东北", "speed_at": NOW - 40,
            "start_city": "广州市", "entered_city": "清远市", "entered_at": NOW - 700, "left_city": "广州市",
            "route": [{"city": "广州市", "at": NOW - 3000}, {"city": "清远市", "at": NOW - 700}],
            "vehicle": "高铁", "home_km": 118.6, "home_km_max": 118.6, "homeward": False}
    base.update(over)
    return base


class Line(unittest.TestCase):
    def test_off_unknown_or_old_means_leave_the_island_alone(self):
        self.assertIsNone(island.island_line(dict(CFG, enabled=False), snap(), NOW))
        self.assertIsNone(island.island_line(CFG, None, NOW))
        self.assertIsNone(island.island_line(CFG, snap(generation=4), NOW))
        self.assertIsNone(island.island_line(CFG, snap(sampled_at=NOW - 16 * 60), NOW))
        # a few minutes old is still her: the collector only writes every minute
        self.assertIsNotNone(island.island_line(CFG, snap(sampled_at=NOW - 6 * 60), NOW))

    def test_a_named_place_comes_first_then_the_sky(self):
        self.assertEqual(island.island_line(CFG, snap(), NOW, PLACES), "在『画室』附近 · 多云 19°")

    def test_without_a_place_the_smallest_name_is_used_under_both_tiers(self):
        self.assertEqual(island.island_line(CFG, snap(), NOW), "在 桂花里 7栋 附近 · 多云 19°")
        line = island.island_line(SPOT_CFG, snap(), NOW)
        self.assertEqual(line, "在 桂花里 7栋 附近 · 多云 19°")
        for word in HIERARCHY:
            self.assertNotIn(word, line)

    def test_no_small_name_falls_back_to_district_only_when_exact(self):
        s = snap()
        s["address"]["spot"] = None
        self.assertEqual(island.island_line(CFG, s, NOW), "在榕南区 · 多云 19°")
        self.assertEqual(island.island_line(SPOT_CFG, s, NOW), "在附近 · 多云 19°")

    def test_an_address_from_far_away_is_not_used(self):
        s = snap()
        s["address"]["lat"] = 23.2      # ten kilometres from the fix
        self.assertEqual(island.island_line(SPOT_CFG, s, NOW), "在附近 · 多云 19°")

    def test_on_the_road_exact_names_the_city_just_left_and_spot_counts_it(self):
        self.assertEqual(island.island_line(CFG, snap(travel=trip()), NOW), "在路上 · 高铁 · 刚过广州市 · 多云 19°")
        self.assertEqual(island.island_line(CFG, snap(travel=trip(left_city=None, entered_city=None)), NOW),
                         "在路上 · 高铁 · 从广州市出发 · 多云 19°")
        line = island.island_line(SPOT_CFG, snap(travel=trip()), NOW)
        self.assertEqual(line, "在路上 · 高铁 · 已过 1 座城 · 多云 19°")
        self.assertNotIn("广州", line)
        self.assertNotIn("清远", line)

    def test_homeward_counts_down_the_kilometres(self):
        # with the sky this one would be 31 characters, so the sky is the part that goes
        self.assertEqual(island.island_line(CFG, snap(travel=trip(homeward=True, home_km=119.4)), NOW),
                         "回家路上 · 高铁 · 离家约 119 公里")
        self.assertEqual(island.island_line(SPOT_CFG, snap(travel=trip(homeward=True, home_km=9.6, vehicle="车")), NOW),
                         "回家路上 · 车上 · 离家约 10 公里 · 多云 19°")

    def test_arrived_stays_ten_minutes_then_gives_way_to_where_she_is(self):
        ended = trip(active=False, ended_at=NOW - 120, ended_by="button", end_home_km=23.0)
        self.assertEqual(island.island_line(CFG, snap(travel=ended), NOW, PLACES), "到了 ♡ · 多云 19°")
        home = dict(ended, end_home_km=0.2)
        self.assertEqual(island.island_line(CFG, snap(travel=home), NOW, PLACES), "到家了 ♡ · 多云 19°")
        later = dict(ended, ended_at=NOW - 11 * 60)
        self.assertEqual(island.island_line(CFG, snap(travel=later), NOW, PLACES), "在『画室』附近 · 多云 19°")
        # a quiet end (half an hour still) is not an arrival worth announcing
        still = dict(ended, ended_by="still")
        self.assertEqual(island.island_line(CFG, snap(travel=still), NOW, PLACES), "在『画室』附近 · 多云 19°")

    def test_low_battery_is_said_before_the_sky(self):
        s = snap(battery={"level": 0.12, "charging": False, "at": NOW - 40})
        self.assertEqual(island.island_line(CFG, s, NOW, PLACES), "在『画室』附近 · 电量低 · 多云 19°")
        charging = snap(battery={"level": 0.12, "charging": True, "at": NOW - 40})
        self.assertEqual(island.island_line(CFG, charging, NOW, PLACES), "在『画室』附近 · 多云 19°")

    def test_never_longer_than_thirty_and_the_sky_is_the_first_to_go(self):
        s = snap()
        s["address"]["spot"] = "某某某某某某某某某某某某某某某某某某花园 12栋"
        line = island.island_line(CFG, s, NOW)
        self.assertLessEqual(len(line), 30)
        self.assertNotIn("多云", line)
        for places in ([{"id": "a", "name": "朋友家的那个很长很长的小区名字", "lat": 23.1235, "lon": 113.3, "crs": "wgs84", "radius_m": 60}],):
            self.assertLessEqual(len(island.island_line(CFG, snap(), NOW, places)), 30)

    def test_stale_or_missing_sky_is_left_out(self):
        s = snap()
        s["weather"]["fetched_at"] = NOW - 3 * 3600
        self.assertEqual(island.island_line(CFG, s, NOW, PLACES), "在『画室』附近")
        s["weather"] = None
        self.assertEqual(island.island_line(CFG, s, NOW, PLACES), "在『画室』附近")


class Posting(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.fail = False

        @contextlib.contextmanager
        def fake_urlopen(req, timeout=None):
            if self.fail:
                raise island.error.URLError("down")
            self.calls.append((req.full_url, dict(req.header_items()), json.loads(req.data.decode("utf-8"))))
            yield io.BytesIO(b"{}")

        patcher = mock.patch.object(island.request, "urlopen", fake_urlopen)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.logged = []

    def test_posts_once_per_change_with_only_line_unless_a_state_is_given(self):
        bridge = island.Bridge("http://127.0.0.1:8787/island", None, None, None, log=self.logged.append)
        self.assertEqual(bridge.tick(CFG, snap(), NOW, PLACES), "在『画室』附近 · 多云 19°")
        self.assertIsNone(bridge.tick(CFG, snap(), NOW + 60, PLACES))
        self.assertEqual(len(self.calls), 1)
        url, headers, body = self.calls[0]
        self.assertEqual(url, "http://127.0.0.1:8787/island")
        self.assertEqual(body, {"line": "在『画室』附近 · 多云 19°"})
        self.assertNotIn("Authorization", headers)
        self.assertEqual(bridge.tick(CFG, snap(travel=trip()), NOW + 120, PLACES), "在路上 · 高铁 · 刚过广州市 · 多云 19°")
        self.assertEqual(len(self.calls), 2)
        with_state = island.Bridge("http://x/island", "happy", None, "secret", log=self.logged.append)
        with_state.tick(CFG, snap(), NOW, PLACES)
        _, headers, body = self.calls[-1]
        self.assertEqual(body["state"], "happy")
        self.assertEqual(headers.get("Authorization"), "Bearer secret")

    def test_logs_say_what_happened_but_never_the_line(self):
        bridge = island.Bridge("http://127.0.0.1:8787/island", None, None, None, log=self.logged.append)
        bridge.tick(CFG, snap(), NOW, PLACES)
        self.assertEqual(len(self.logged), 1)
        self.assertIn("island_posted", self.logged[0])
        for word in ("画室", "多云", "盛世"):
            self.assertNotIn(word, self.logged[0])

    def test_off_posts_the_idle_line_once_and_nothing_without_one(self):
        quiet = island.Bridge("http://x/island", None, None, None, log=self.logged.append)
        self.assertIsNone(quiet.tick(dict(CFG, enabled=False), snap(), NOW, PLACES))
        self.assertEqual(self.calls, [])
        idle = island.Bridge("http://x/island", None, "在呢。", None, log=self.logged.append)
        self.assertEqual(idle.tick(dict(CFG, enabled=False), snap(), NOW, PLACES), "在呢。")
        self.assertIsNone(idle.tick(dict(CFG, enabled=False), snap(), NOW + 60, PLACES))
        # switched back on: the place replaces the idle line; switched off again: idle again
        self.assertEqual(idle.tick(CFG, snap(), NOW + 120, PLACES), "在『画室』附近 · 多云 19°")
        self.assertEqual(idle.tick(CFG, snap(sampled_at=NOW - 3600), NOW + 180, PLACES), "在呢。")
        self.assertEqual(len(self.calls), 3)

    def test_a_failed_post_is_retried_next_minute(self):
        bridge = island.Bridge("http://x/island", None, None, None, log=self.logged.append)
        self.fail = True
        self.assertIsNone(bridge.tick(CFG, snap(), NOW, PLACES))
        self.assertIn("island_post_failed URLError", self.logged[-1])
        self.assertIsNone(bridge.last)
        self.fail = False
        self.assertEqual(bridge.tick(CFG, snap(), NOW + 60, PLACES), "在『画室』附近 · 多云 19°")


class CommandLine(unittest.TestCase):
    def test_print_reads_the_files_it_is_pointed_at(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            (d / "config.json").write_text(json.dumps(SPOT_CFG), encoding="utf-8")
            (d / "latest.json").write_text(json.dumps(snap(sampled_at=NOW)), encoding="utf-8")
            (d / "places.json").write_text(json.dumps({"places": PLACES}), encoding="utf-8")
            out = io.StringIO()
            with mock.patch.object(island.time, "time", lambda: NOW + 30), contextlib.redirect_stdout(out):
                code = island.main(["--print", "--config", str(d / "config.json"), "--latest", str(d / "latest.json"),
                                    "--places", str(d / "places.json")])
            self.assertEqual(code, 0)
            self.assertEqual(out.getvalue().strip(), "在『画室』附近 · 多云 19°")

    def test_url_is_required_to_post(self):
        with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
            island.main(["--once"])


if __name__ == "__main__":
    unittest.main()
