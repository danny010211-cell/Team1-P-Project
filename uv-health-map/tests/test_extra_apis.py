"""추가 연동 API의 계산 부분 테스트 (네트워크 사용 안 함)

  python -m unittest discover -s tests -v
"""
import os
import sys
import unittest
from datetime import datetime
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server  # noqa: E402


class TimeFormat(unittest.TestCase):
    def test_hhmm(self):
        self.assertEqual(server._hhmm("0737 "), "07:37")
        self.assertEqual(server._hhmm(122537), "12:25")  # 남중 시각 HHMMSS
        self.assertIsNone(server._hhmm("-"))
        self.assertIsNone(server._hhmm(""))

    def test_mid_tmfc_uses_latest_issue(self):
        kst = server.KST if hasattr(server, "KST") else None
        f = lambda h: datetime(2026, 12, 12, h, 30, tzinfo=kst)  # noqa: E731
        self.assertEqual(server.mid_tmfc(f(3)).strftime("%Y%m%d%H%M"), "202612111800")
        self.assertEqual(server.mid_tmfc(f(6)).strftime("%Y%m%d%H%M"), "202612120600")
        self.assertEqual(server.mid_tmfc(f(19)).strftime("%Y%m%d%H%M"), "202612121800")

    def test_mid_regions_cover_17(self):
        self.assertEqual(set(server.MID_REG), {r["areaNo"] for r in server.REGIONS})


class MountainWeather(unittest.TestCase):
    DATA = {"tm": "2026-12-12 03:20", "items": [
        {"obsname": "무주 덕유산", "tm2m": -2.5}, {"obsname": "양양 시루봉", "tm2m": -1.1},
        {"obsname": "양양 북암령", "tm2m": "-"}, {"obsname": "서울 관악산", "tm2m": 3.0}]}

    def run_search(self, word, addr=""):
        with mock.patch.object(server, "fetch_mtweather_all", return_value=self.DATA):
            return server.search_mtweather(word, addr)

    def test_name_match_first(self):
        r = self.run_search("덕유산")
        self.assertEqual(r["match"], "name")
        self.assertEqual([x["name"] for x in r["items"]], ["무주 덕유산"])

    def test_falls_back_to_same_sigun_and_skips_missing(self):
        r = self.run_search("설악산_대청봉", "강원특별자치도 양양군 서면 오색리")
        self.assertEqual(r["match"], "sigun")
        self.assertEqual([x["name"] for x in r["items"]], ["양양 시루봉"])  # 값이 없는 관측소는 제외

    def test_no_match(self):
        r = self.run_search("한라산", "제주특별자치도 제주시")
        self.assertEqual(r["items"], [])
        self.assertIsNone(r["match"])


if __name__ == "__main__":
    unittest.main()
