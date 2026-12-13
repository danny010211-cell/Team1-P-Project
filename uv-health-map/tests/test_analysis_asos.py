"""연구 분석 1단계: ASOS 일자료 수집 테스트 (네트워크 사용 안 함)"""
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "analysis"))
sys.path.insert(0, ROOT)
import fetch_asos  # noqa: E402


class AsosFetch(unittest.TestCase):
    def test_station_map(self):
        self.assertEqual(fetch_asos.asos_station("13"), "185")
        self.assertEqual(fetch_asos.asos_station("132"), "129")
        self.assertEqual(fetch_asos.asos_station("108"), "108")

    def test_parse_blank_fields(self):
        item = {"tm": "2024-01-25", "stnId": "108", "sumSsHr": "9.4", "ssDur": "10.1", "avgTca": "0.0",
                "sumGsr": "", "sumRn": "", "ddMes": "", "avgTa": "-5.1", "maxTa": "-0.5", "avgRhm": "40"}
        r = fetch_asos.parse_items([item])[0]
        self.assertEqual(r["date"], "2024-01-25")
        self.assertEqual(r["asos_id"], "108")
        self.assertEqual(r["sun_hr"], 9.4)
        self.assertIsNone(r["solar"])
        self.assertEqual(r["rain"], 0.0)
        self.assertEqual(r["snow_cm"], 0.0)
        self.assertAlmostEqual(r["sun_ratio"], 93.1, places=1)
        self.assertEqual(r["ta_max"], -0.5)

    def test_skip_existing_chunk(self):
        calls = []
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "108_2020.json")
            with open(path, "w") as f:
                f.write("[]")
            got = fetch_asos.fetch_chunk("108", 2020, d, caller=lambda *a, **k: calls.append(1))
            self.assertEqual(got, path)
            self.assertEqual(calls, [])


if __name__ == "__main__":
    unittest.main()
