"""연구 분석 2단계: 자외선·판정·기상 결합 테스트"""
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "analysis"))
sys.path.insert(0, ROOT)
import pandas as pd  # noqa: E402
import build_dataset  # noqa: E402

UV = """date,station_id,station_name,variable,observed_value,unit,source,collected_at,quality_flag,valid_snapshots
2024-01-01,108,서울,UV-B,0.10,MED/10min,x,x,ok,5
2024-01-01,108,서울,UV-A,,J/cm2/10min,x,x,missing,0
2024-07-02,108,서울,UV-B,0.35,MED/10min,x,x,ok,5
2024-07-03,108,서울,UV-B,0.30,MED/10min,x,x,ok,5
2024-07-02,108,서울,UVI,7,,x,x,ok,5
"""
WX = """date,asos_id,uv_station,sun_hr,sun_ratio,cloud,solar,rain,snow_cm,ta_avg,ta_max,rh
2024-01-01,108,108,5,50,3,8,0,3,-2,1,50
2024-07-02,108,108,9,70,4,20,0,0,27,31,70
"""


class Dataset(unittest.TestCase):
    def _build(self):
        with tempfile.TemporaryDirectory() as d:
            u, w = os.path.join(d, "uv.csv"), os.path.join(d, "wx.csv")
            open(u, "w", encoding="utf-8").write(UV)
            open(w, "w", encoding="utf-8").write(WX)
            return build_dataset.build(u, w, judge=False)

    def test_only_ok_rows(self):
        df, _ = self._build()
        self.assertEqual(set(df["variable"]), {"UV-B"})   # UV-A 결측 행·UVI 제외
        self.assertEqual(len(df), 3)

    def test_features(self):
        df, _ = self._build()
        jan = df[df["date"] == "2024-01-01"].iloc[0]
        jul = df[df["date"] == "2024-07-02"].iloc[0]
        self.assertAlmostEqual(jan["doy_cos"], 1.0, places=2)
        self.assertLess(jul["doy_cos"], -0.99)
        self.assertEqual(jan["snow_flag"], 1)
        self.assertEqual(jul["snow_flag"], 0)
        self.assertEqual(jan["year"], 2024)

    def test_missing_weather_rows_dropped_and_counted(self):
        df, stats = self._build()
        self.assertEqual(stats["rows_uv"], 3)
        self.assertEqual(stats["rows_no_weather"], 1)   # 2024-07-03 기상 없음
        self.assertEqual(stats["rows_model"], 2)
        self.assertTrue(df[df["date"] == "2024-07-03"]["sun_hr"].isna().all())


if __name__ == "__main__":
    unittest.main()
