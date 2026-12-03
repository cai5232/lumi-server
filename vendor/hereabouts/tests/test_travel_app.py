"""在路上 on the App side: the [位置] line while on the road."""
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STAGE = ROOT / "integrations/hermes-plugin"
spec = importlib.util.spec_from_file_location("loc_plugin_travel", STAGE / "hereabouts_location/__init__.py")
plugin = importlib.util.module_from_spec(spec)
spec.loader.exec_module(plugin)

NOW = 1_800_000_000.0
CFG = {"enabled": True, "generation": 5, "device_id": "d", "source_crs": "wgs84"}
TRAVEL = {"active": True, "mode": "auto", "since": NOW - 1500, "fast_streak": 2, "speed_kmh": 281.4, "heading": "东北",
          "speed_at": NOW - 40, "entered_city": "清远市", "entered_at": NOW - 300, "left_city": "广州市",
          "start_city": "广州市", "ended_at": None, "ended_by": None, "switch_at": 0}
SNAP = {"generation": 5, "device_id": "d", "source_crs": "wgs84", "latitude": 23.70, "longitude": 113.05,
        "accuracy_m": 650.0, "sampled_at": NOW - 40, "status": "ok",
        "address": {"text": "广东省清远市清城区某镇某村", "lat": 23.66, "lon": 113.04, "crs": "wgs84"},
        "battery": {"level": 0.72, "charging": False, "at": NOW - 60}, "travel": TRAVEL}


class TravelLine(unittest.TestCase):
    def test_on_the_road_her_four_things_in_order(self):
        line = plugin.format_location(plugin.current(CFG, SNAP), NOW)
        self.assertEqual(line, "[位置] 在路上；附近：广东省清远市清城区某镇某村；约 281 km/h 往东北；"
                               "刚过广州市（%s 进清远市）；设备定位：%s；误差约650米；电量 72%%。"
                         % (plugin._when(NOW - 300, NOW), plugin._when(NOW - 40, NOW)))
        self.assertNotIn("不可靠", line)  # a wide fix is normal on a train

    def test_address_kilometres_back_still_counts_but_not_further(self):
        far = dict(SNAP, address=dict(SNAP["address"], lat=23.60))  # ~11 km back
        self.assertIn("地址未更新", plugin.format_location(plugin.current(CFG, far), NOW))

    def test_manual_start_and_stopped_wording(self):
        snap = dict(SNAP, travel=dict(TRAVEL, mode="manual", speed_kmh=0.0, left_city=None, entered_city="广州市",
                                      start_city="广州市"))
        line = plugin.format_location(plugin.current(CFG, snap), NOW)
        self.assertTrue(line.startswith("[位置] 在路上（手动开启）；附近：广东省清远市清城区某镇某村；暂时停着；从广州市出发；"))
        stale_speed = dict(SNAP, travel=dict(TRAVEL, speed_at=NOW - 400))
        self.assertNotIn("km/h", plugin.format_location(plugin.current(CFG, stale_speed), NOW))

    def test_vehicle_route_and_the_road_home(self):
        # Extras: the collector's vehicle guess, the cities passed, and the homeward reading
        travel = dict(TRAVEL, vehicle="高铁", homeward=True, home_km=118.6,
                      route=[{"city": "韶关市", "at": NOW - 1500}, {"city": "清远市", "at": NOW - 900},
                             {"city": "广州市", "at": NOW - 600}, {"city": "清远市", "at": NOW - 300}])
        line = plugin.format_location(plugin.current(CFG, dict(SNAP, travel=travel)), NOW)
        self.assertTrue(line.startswith("[位置] 回家路上，坐的是高铁；附近：广东省清远市清城区某镇某村；约 281 km/h 往东北；"))
        self.assertIn("一路经过清远市、广州市", line)
        self.assertIn("离家还有约 119 公里", line)
        # a short trip: no "经过", not homeward: no distance, an unknown vehicle: nothing said about it
        plain = plugin.format_location(plugin.current(CFG, dict(SNAP, travel=dict(TRAVEL, route=[{"city": "广州市", "at": 1}]))), NOW)
        self.assertNotIn("经过", plain)
        self.assertNotIn("离家", plain)
        self.assertTrue(plain.startswith("[位置] 在路上；"))
        plane = plugin.format_location(plugin.current(CFG, dict(SNAP, travel=dict(TRAVEL, vehicle="飞机"))), NOW)
        self.assertIn("坐的是飞机", plane)

    def test_off_the_road_is_the_ordinary_line(self):
        snap = dict(SNAP, travel=dict(TRAVEL, active=False), accuracy_m=20.0, latitude=23.66, longitude=113.04)
        line = plugin.format_location(plugin.current(CFG, snap), NOW)
        self.assertTrue(line.startswith("[位置] 附近：广东省清远市清城区某镇某村；坐标："))
        self.assertNotIn("在路上", line)
        # and the old 5-minute rule still wins over travel
        old = dict(SNAP, sampled_at=NOW - 400)
        self.assertTrue(plugin.format_location(plugin.current(CFG, old), NOW).startswith("[位置] 最后已知："))


if __name__ == "__main__":
    unittest.main()
