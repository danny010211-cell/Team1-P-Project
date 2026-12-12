"""해수욕장·법정동코드·농업주산지·국민건강영양조사·생활안전지도 연동 테스트 (네트워크 사용 안 함)

  python -m unittest discover -s tests -v
"""
import json
import os
import sys
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tools"))
import server  # noqa: E402
import build_beach_index  # noqa: E402


class BeachIndex(unittest.TestCase):
    def test_grid_roundtrip(self):
        # 격자 → 위경도 → 격자로 되돌리면 같은 격자여야 함 (전국 여러 지점)
        for g in [(60, 127), (98, 76), (52, 38), (49, 124), (90, 137), (144, 123)]:
            lat, lon = build_beach_index.grid_to_latlon(*g)
            self.assertEqual(server.latlon_to_grid(lat, lon), g)

    def test_points_file(self):
        path = os.path.join(ROOT, "data", "beach_points.json")
        self.assertTrue(os.path.exists(path))
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
        self.assertEqual(d["count"], len(d["points"]))
        self.assertGreater(d["count"], 300)
        for p in d["points"]:
            self.assertTrue(32.5 < p["lat"] < 39 and 124 < p["lon"] < 132, p)

    def test_nearest_point_and_distance(self):
        pts = [{"num": 1, "lat": 37.45, "lon": 126.35, "tideStation": "인천"},
               {"num": 304, "lat": 35.14, "lon": 129.14, "tideStation": "부산"}]
        with mock.patch.object(server, "_beach_points", return_value=pts), \
                mock.patch.object(server, "cached", side_effect=lambda k, t, fn: {"num": int(k.split(":")[1])}):
            r = server.fetch_beach(35.16, 129.16)
        self.assertEqual(r["num"], 304)
        self.assertLess(r["km"], 5)


class FarmWeather(unittest.TestCase):
    def test_rejects_bad_code(self):
        with self.assertRaises(server.ApiError):
            server.fetch_farm_weather("12ab")

    def test_not_main_area_when_no_data(self):
        def no_data(*a, **k):
            raise server.ApiError("03", "NO_DATA")
        with mock.patch.object(server, "call_api", side_effect=no_data), \
                mock.patch.object(server, "cached", side_effect=lambda k, t, fn: fn()):
            self.assertFalse(server.fetch_farm_weather("1111000000")["isMainArea"])

    def test_crops_merged(self):
        rows = [{"areaName": "평택", "dayMaxTa": 8, "dayMinTa": 4, "dayAvgTa": 5, "dayAvgRhm": 85, "daySumRn": 0,
                 "dayAvgWs": 2, "wrnCount": 0, "paCropName": "무", "paCropSpeName": "봄"},
                {"paCropName": "무", "paCropSpeName": "봄"}, {"paCropName": "배", "paCropSpeName": "-"}]
        with mock.patch.object(server, "call_api", return_value={"items": {"item": rows}}), \
                mock.patch.object(server, "cached", side_effect=lambda k, t, fn: fn()):
            r = server.fetch_farm_weather("4122000000")
        self.assertTrue(r["isMainArea"])
        self.assertEqual(r["crops"], ["무(봄)", "배"])
        self.assertNotIn("sunHours", r)   # 일조시간은 0으로만 와서 쓰지 않음


class Routes(unittest.TestCase):
    def test_new_routes_exist(self):
        src = open(os.path.join(ROOT, "server.py"), encoding="utf-8").read()
        for p in ("/api/beach", "/api/sigungu", "/api/farmwx", "/api/knhanes", "/api/safemap/status"):
            self.assertIn(f'path == "{p}"', src)

    def test_health_does_not_show_key_parts(self):
        src = open(os.path.join(ROOT, "server.py"), encoding="utf-8").read()
        self.assertNotIn('"keyHead"', src)
        self.assertNotIn('"keyTail"', src)


if __name__ == "__main__":
    unittest.main()
