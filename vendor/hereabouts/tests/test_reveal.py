"""reveal=spot: the model (and /latest) get the smallest named place and nothing above it."""
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
spec = importlib.util.spec_from_file_location("loc_plugin_reveal", ROOT / "integrations/hermes-plugin/hereabouts_location/__init__.py")
plugin = importlib.util.module_from_spec(spec)
spec.loader.exec_module(plugin)
import collector  # noqa: E402
import context  # noqa: E402

NOW = 1_800_000_000.0
CFG = {"enabled": True, "generation": 5, "device_id": "d", "source_crs": "wgs84", "reveal": "spot"}
SNAP = {"generation": 5, "device_id": "d", "source_crs": "wgs84", "latitude": 23.123456, "longitude": 113.3,
        "accuracy_m": 18.4, "sampled_at": NOW - 40, "status": "ok",
        "address": {"text": "广东省广州市榕南区某某街道某某路103号桂花里", "district": "榕南区", "city": "广州市",
                    "adcode": "440199", "spot": "桂花里 7栋", "lat": 23.1235, "lon": 113.3, "crs": "wgs84"},
        "weather": {"text": "多云", "temp": 19.2, "humidity": 72, "wind_dir": "北", "wind_power": "≤3", "city": "广州市",
                    "fetched_at": NOW - 600, "reported_at": NOW - 900, "days": []},
        "battery": {"level": 0.72, "charging": False, "at": NOW - 40}}
HIERARCHY = ("广东", "广州", "榕南", "某某路", "103", "23.12", "113.3", "WGS")


def _no_hierarchy(test, text):
    for word in HIERARCHY:
        test.assertNotIn(word, text)


class SpotLine(unittest.TestCase):
    def test_level_defaults_to_exact_and_fails_towards_spot(self):
        self.assertEqual(plugin.reveal_level({}), "exact")
        self.assertEqual(plugin.reveal_level({"reveal": "exact"}), "exact")
        self.assertEqual(plugin.reveal_level({"reveal": ""}), "exact")
        self.assertEqual(plugin.reveal_level(None), "exact")
        for typo in ("spot", "Spot", "exakt", "district", 3):
            self.assertEqual(plugin.reveal_level({"reveal": typo}), "spot", typo)

    def test_exact_is_unchanged(self):
        line = plugin.format_location(SNAP, NOW)
        self.assertIn("附近：广东省广州市榕南区某某街道某某路103号桂花里", line)
        self.assertIn("坐标：23.123456,113.300000（WGS-84）", line)
        self.assertEqual(plugin.public_snapshot(SNAP, "exact"), SNAP)

    def test_spot_names_only_the_small_place(self):
        line = plugin.format_location(SNAP, NOW, [], "spot")
        self.assertEqual(line, "[位置] 附近：桂花里 7栋；设备定位：%s；误差约18米；电量 72%%。"
                         % plugin._when(NOW - 40, NOW))
        _no_hierarchy(self, line)

    def test_spot_keeps_her_own_place_names(self):
        places = [{"name": "朋友家", "lat": 23.123456, "lon": 113.3, "radius_m": 30, "crs": "wgs84"}]
        line = plugin.format_location(SNAP, NOW, places, "spot")
        self.assertIn("附近：桂花里 7栋；常用地点：「朋友家」附近；", line)
        _no_hierarchy(self, line)

    def test_spot_without_a_name_says_so_instead_of_falling_back(self):
        snap = dict(SNAP, address=dict(SNAP["address"], spot=None))
        line = plugin.format_location(snap, NOW, [], "spot")
        self.assertTrue(line.startswith("[位置] 附近没有叫得出名字的地方；设备定位"))
        _no_hierarchy(self, line)
        # the address point no longer matching the fix: same words, never the coordinates
        moved = plugin.format_location(dict(SNAP, latitude=23.13), NOW, [], "spot")
        self.assertTrue(moved.startswith("[位置] 附近没有叫得出名字的地方；"))
        _no_hierarchy(self, moved)

    def test_spot_stale_line(self):
        stale = plugin.format_location(dict(SNAP, sampled_at=NOW - 301), NOW, [], "spot")
        self.assertTrue(stale.startswith("[位置] 最后已知：桂花里 7栋；设备定位："))
        self.assertIn("已超过 5 分钟", stale)
        _no_hierarchy(self, stale)
        no_name = plugin.format_location(dict(SNAP, sampled_at=NOW - 301, address=dict(SNAP["address"], spot=None)),
                                         NOW, [], "spot")
        self.assertTrue(no_name.startswith("[位置] 最后已知：附近没有叫得出名字的地方；"))
        _no_hierarchy(self, no_name)

    def test_spot_on_the_road_has_no_cities(self):
        travel = {"active": True, "mode": "auto", "since": NOW - 7200, "speed_kmh": 281.4, "heading": "东北",
                  "speed_at": NOW - 40, "max_kmh": 287.4, "start_city": "广州市", "entered_city": "清远市",
                  "entered_at": NOW - 1800, "left_city": "广州市", "vehicle": "高铁", "homeward": True, "home_km": 118.6,
                  "route": [{"city": "广州市", "at": NOW - 7200}, {"city": "韶关市", "at": NOW - 3000},
                            {"city": "清远市", "at": NOW - 1800}]}
        snap = dict(SNAP, travel=travel, address=dict(SNAP["address"], spot="某某服务区"))
        exact = plugin.format_location(snap, NOW)
        self.assertIn("刚过广州市", exact)
        self.assertIn("一路经过韶关市", exact)
        line = plugin.format_location(snap, NOW, [], "spot")
        self.assertEqual(line, "[位置] 回家路上，坐的是高铁；附近：某某服务区；约 281 km/h 往东北；%s 出发；"
                               "%s 途经另一座城市；一路已经过 2 座城市；"
                               "离家还有约 119 公里；设备定位：%s；误差约18米；电量 72%%。"
                         % (plugin._when(NOW - 7200, NOW), plugin._when(NOW - 1800, NOW), plugin._when(NOW - 40, NOW)))
        for city in ("广州", "清远", "韶关"):
            self.assertNotIn(city, line)
        # a trip still inside its first city: departure only
        first = dict(travel, left_city=None, entered_city=None, entered_at=None, route=travel["route"][:1])
        line = plugin.format_location(dict(snap, travel=first), NOW, [], "spot")
        self.assertNotIn("途经", line)
        self.assertNotIn("座城市", line)
        self.assertIn("出发；", line)

    def test_spot_weather_has_no_city(self):
        self.assertTrue(plugin.format_weather(SNAP, NOW).startswith("[天气] 广州市 多云 19°；"))
        sky = plugin.format_weather(SNAP, NOW, "spot")
        self.assertTrue(sky.startswith("[天气] 头顶 多云 19°；湿度72%；北风≤3级。"), sky)
        self.assertNotIn("广州", sky)

    def test_public_snapshot_is_scrubbed(self):
        travel = {"active": True, "start_city": "广州市", "entered_city": "清远市", "left_city": "广州市", "end_city": None,
                  "end_text": "到了广州市", "route": [{"city": "广州市", "at": 1}], "speed_kmh": 10.0, "homeward": False,
                  "home_km": 3.2, "vehicle": None}
        pub = plugin.public_snapshot(dict(SNAP, travel=travel), "spot")
        self.assertNotIn("广州", json.dumps(pub, ensure_ascii=False))
        for key in ("latitude", "longitude", "source_crs"):
            self.assertNotIn(key, pub)
        self.assertEqual(pub["address"], {"spot": "桂花里 7栋"})
        self.assertNotIn("city", pub["weather"])
        self.assertEqual(pub["weather"]["text"], "多云")
        self.assertEqual(pub["travel"], {"active": True, "speed_kmh": 10.0, "homeward": False, "home_km": 3.2, "vehicle": None,
                                         "cities_passed": 0})
        two = plugin.public_snapshot(dict(SNAP, travel=dict(travel, entered_at=5.0,
                                                               route=[{"city": "广州市", "at": 1}, {"city": "清远市", "at": 5}])), "spot")
        self.assertEqual(two["travel"]["cities_passed"], 1)
        self.assertEqual(two["travel"]["entered_at"], 5.0)
        self.assertNotIn("清远", json.dumps(two, ensure_ascii=False))
        self.assertEqual(pub["battery"], SNAP["battery"])
        self.assertEqual(pub["generation"], 5)
        # unchanged inputs: the collector's file is not touched
        self.assertIn("latitude", SNAP)
        self.assertIsNone(plugin.public_snapshot(None, "spot"))
        self.assertEqual(plugin.public_snapshot({}, "spot"), {})


class SpotThroughContextAndPlugin(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        d = Path(self.dir.name)
        (d / "config.json").write_text(json.dumps(CFG))
        (d / "latest.json").write_text(json.dumps(SNAP))
        (d / "places.json").write_text(json.dumps({"places": []}))
        self.mod = context.load_formatter(d / "config.json", d / "latest.json", d / "places.json")
        plugin.CONFIG, plugin.LATEST, plugin.PLACES = d / "config.json", d / "latest.json", d / "places.json"

    def tearDown(self):
        self.dir.cleanup()

    def test_build_scrubs_both_the_line_and_the_snapshot(self):
        out = context.build(self.mod, NOW)
        _no_hierarchy(self, json.dumps(out, ensure_ascii=False))
        self.assertTrue(out["context"].startswith("[位置] 附近：桂花里 7栋；"))
        self.assertIn("[天气] 头顶 多云 19°", out["context"])
        self.assertEqual(out["snapshot"]["address"], {"spot": "桂花里 7栋"})

    def test_hermes_hook_reads_the_level_from_config(self):
        from unittest.mock import patch
        with patch("time.time", return_value=NOW):
            got = plugin.pre_llm_call(platform="telegram", app_lane=None)
        _no_hierarchy(self, got["context"])
        self.assertIn("桂花里 7栋", got["context"])


class PickSpot(unittest.TestCase):
    """The collector's ladder over AMap's regeocode (extensions=all)."""

    def test_building_and_neighbourhood(self):
        rc = {"addressComponent": {"building": {"name": "7栋", "type": []}, "neighborhood": {"name": "桂花里", "type": "商务住宅"},
                                   "streetNumber": {"street": "某某路", "number": "103号"}, "township": "某某街道"},
              "aois": [{"name": "桂花里", "distance": "0"}], "pois": [{"name": "某某便利店", "distance": "12.3"}]}
        self.assertEqual(collector.pick_spot(rc), "桂花里 7栋")
        rc["addressComponent"]["building"]["name"] = "桂花里7栋"
        self.assertEqual(collector.pick_spot(rc), "桂花里7栋")

    def test_area_only_then_aoi(self):
        rc = {"addressComponent": {"building": {"name": []}, "neighborhood": {"name": "桂花里"}}}
        self.assertEqual(collector.pick_spot(rc), "桂花里")
        rc = {"addressComponent": {"building": {"name": []}, "neighborhood": {"name": []}},
              "aois": [{"name": "某某公园", "distance": "0"}]}
        self.assertEqual(collector.pick_spot(rc), "某某公园")

    def test_nearest_poi_within_fifty_metres_else_street(self):
        rc = {"addressComponent": {"building": {"name": []}, "neighborhood": {"name": []},
                                   "streetNumber": {"street": "体育西路", "number": "103号"}, "township": "榕南南街道"},
              "pois": [{"name": "远处的店", "distance": "120"}, {"name": "门口的咖啡", "distance": "18"},
                       {"name": "隔壁的花店", "distance": "30"}]}
        self.assertEqual(collector.pick_spot(rc), "门口的咖啡")
        rc["pois"] = [{"name": "远处的店", "distance": "120"}]
        self.assertEqual(collector.pick_spot(rc), "体育西路")
        rc["addressComponent"]["streetNumber"] = {"street": [], "number": []}
        self.assertEqual(collector.pick_spot(rc), "榕南南街道")
        rc["addressComponent"]["township"] = []
        self.assertIsNone(collector.pick_spot(rc))
        self.assertIsNone(collector.pick_spot(None))
        self.assertIsNone(collector.pick_spot({}))

    def test_geocoder_leaves_the_spot_beside_the_city(self):
        calls = []

        def fake_get(endpoint, params, key):
            calls.append((endpoint, params))
            if endpoint.startswith("assistant"):
                return {"locations": "113.30,23.12"}
            return {"regeocode": {"formatted_address": "广东省广州市榕南区某某路103号桂花里",
                                  "addressComponent": {"adcode": "440199", "district": "榕南区", "city": "广州市",
                                                       "province": "广东省", "building": {"name": "7栋"},
                                                       "neighborhood": {"name": "桂花里"}}}}
        from unittest.mock import patch
        with patch.object(collector, "_amap_get", fake_get):
            geocode = collector.amap_geocoder("k")
            self.assertEqual(geocode(23.12, 113.30, "wgs84"), "广东省广州市榕南区某某路103号桂花里")
        self.assertEqual(geocode.last_spot, "桂花里 7栋")
        self.assertEqual(geocode.last_city, "广州市")
        self.assertEqual(calls[-1][1]["extensions"], "all")


if __name__ == "__main__":
    unittest.main()
