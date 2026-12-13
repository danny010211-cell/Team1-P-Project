"""연구 분석 3단계: 모형·통계 함수 테스트"""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "analysis"))
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import model  # noqa: E402


class Model(unittest.TestCase):
    def test_time_split_no_leak(self):
        df = pd.DataFrame({"date": ["2016-01-01", "2023-12-31", "2024-01-01", "2026-12-09"], "v": [1, 2, 3, 4]})
        tr, te = model.time_split(df)
        self.assertLess(tr["date"].max(), "2024-01-01")
        self.assertGreaterEqual(te["date"].min(), "2024-01-01")
        self.assertEqual(len(tr) + len(te), 4)

    def test_kappa_known(self):
        self.assertAlmostEqual(model.cohen_kappa([1, 1, 0, 0], [1, 0, 0, 0]), 0.5)

    def test_residual_table_excludes_undetermined(self):
        test_df = pd.DataFrame({"final_result": ["high", "high", "normal", "undetermined", "undetermined"]})
        r = np.array([2.5, 0.3, -0.1, 5.0, 5.0])
        t = model.residual_table(test_df, r)
        self.assertNotIn("undetermined", t)
        self.assertEqual(t["high"]["n"], 2)
        self.assertEqual(t["high"]["unexplained"], 1)
        self.assertAlmostEqual(t["high"]["ratio"], 0.5)
        self.assertEqual(t["normal"]["unexplained"], 0)

    def test_unexplained_by_station(self):
        out = pd.DataFrame({"station_id": ["165", "165", "108", "108"], "station_name": ["목포", "목포", "서울", "서울"],
                            "final_result": ["high", "high", "high", "normal"], "std_resid": [3.0, 2.1, 0.5, 4.0]})
        t = model.unexplained_by_station(out)
        self.assertEqual(t[0], {"id": "165", "name": "목포", "anomalies": 2, "unexplained": 2})
        self.assertEqual(t[1]["unexplained"], 0)   # 정상(normal) 행은 이상 수에 넣지 않음

    def test_metrics_excluding_station(self):
        out = pd.DataFrame({"station_id": ["165", "108", "108"], "value": [9.0, 1.0, 2.0], "pred": [0.0, 1.0, 2.0]})
        m = model.metrics_excluding(out, "165")
        self.assertEqual(m["n"], 2)
        self.assertEqual(m["mae"], 0.0)
        out["pred_base"] = [0.0, 0.0, 0.0]
        self.assertEqual(model.metrics_excluding(out, "165", "pred_base")["mae"], 1.5)

    def test_residual_table_excluding_station_restandardizes(self):
        out = pd.DataFrame({"date": ["2024-01-0%d" % i for i in range(1, 8)], "station_id": ["165"] + ["108"] * 6, "final_result": ["high"] + ["normal"] * 5 + ["high"],
                            "value": [9.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.9], "pred": [0.0] + [1.0] * 6})
        t = model.residual_table_excluding(out, "165")
        self.assertEqual(t["high"]["n"], 1)          # 목포 행은 빠짐
        self.assertEqual(t["high"]["unexplained"], 1)  # 목포 없이 다시 표준화하면 1.9는 큰 잔차

    def test_standardize_by_month(self):
        # 겨울(1월)은 잔차가 작고 여름(7월)은 크다 → 월별로 표준화하면 1월의 0.3도 큰 잔차가 된다
        dates = ["2024-01-%02d" % i for i in range(1, 11)] + ["2024-07-%02d" % i for i in range(1, 11)]
        resid = np.array([0.0] * 9 + [0.03] + [0.0, 1.0, -1.0, 0.5, -0.5, 1.5, -1.5, 0.8, -0.8, 1.2])
        z = model.standardize_by_month(resid, pd.Series(dates))
        self.assertGreater(z[9], 2)          # 1월의 0.03 → 1월 안에서 큼
        self.assertLess(abs(z[19]), 2)       # 7월의 1.2 → 7월 안에서는 보통

    def test_anomaly_rates_candidate_excludes_discordant(self):
        df = pd.DataFrame({"variable": ["UV-B"] * 4, "month": [1, 1, 1, 1], "station_id": ["108"] * 4, "station_name": ["서울"] * 4,
                           "final_result": ["high", "discordant", "normal", "normal"]})
        r = model.anomaly_rates(df)["UV-B"]
        self.assertAlmostEqual(r["monthly"][1]["cand"], 0.25)
        self.assertAlmostEqual(r["overall_cand"], 0.25)
        self.assertAlmostEqual(r["station"][0]["cand"], 0.25)


if __name__ == "__main__":
    unittest.main()
