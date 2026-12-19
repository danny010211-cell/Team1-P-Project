"""
uv_obs.py 테스트 (표준 라이브러리 unittest, 네트워크 사용 안 함)

  python -m unittest discover -s tests -v
"""
import csv
import math
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import uv_obs  # noqa: E402


def make_rows(station, variable, start_year, end_iso, fn):
    from datetime import date, timedelta
    rows = []
    d = date(start_year, 1, 1)
    end = date.fromisoformat(end_iso)
    while d <= end:
        iso = d.isoformat()
        v = fn(iso)
        rows.append({"date": iso, "station_id": station, "station_name": station, "variable": variable,
                     "observed_value": v, "quality_flag": "ok" if v is not None else "missing"})
        d += timedelta(days=1)
    return rows


class Stats(unittest.TestCase):
    def test_sample_std_and_quantile_type7(self):
        self.assertAlmostEqual(uv_obs.sample_std([2, 4, 4, 4, 5, 5, 7, 9]), 2.138089935, places=8)
        self.assertEqual(uv_obs.quantile([1, 2, 3, 4], 0.25), 1.75)
        self.assertEqual(uv_obs.quantile([1, 2, 3, 4], 0.75), 3.25)
        self.assertTrue(math.isnan(uv_obs.sample_std([1])))

    def test_z_boundaries_and_zero_std(self):
        base = [0.0, 2.0] * 20  # 평균 1, 표준편차 ≈1.0127
        sd = uv_obs.sample_std(base)
        self.assertEqual(uv_obs.z_score_test(1 + 2 * sd, base)["result"], "high")
        self.assertEqual(uv_obs.z_score_test(1 - 2 * sd, base)["result"], "low")
        self.assertEqual(uv_obs.z_score_test(1.5, base)["result"], "normal")
        r = uv_obs.z_score_test(5, [3.0] * 40)
        self.assertEqual(r["result"], "undetermined")
        self.assertIsNone(r["z"])

    def test_iqr_boundary_equal_is_normal(self):
        base = [1, 2, 3, 4]  # Q1 1.75, Q3 3.25, IQR 1.5 → 하한 -0.5, 상한 5.5
        self.assertEqual(uv_obs.iqr_test(5.5, base)["result"], "normal")
        self.assertEqual(uv_obs.iqr_test(5.51, base)["result"], "high")
        self.assertEqual(uv_obs.iqr_test(-0.51, base)["result"], "low")

    def test_combine_table(self):
        c = uv_obs.combine
        self.assertEqual(c("normal", "normal"), "normal")
        self.assertEqual(c("high", "high"), "high")
        self.assertEqual(c("low", "low"), "low")
        self.assertEqual(c("high", "normal"), "discordant")
        self.assertEqual(c("normal", "low"), "discordant")
        self.assertEqual(c("high", "low"), "discordant")
        self.assertEqual(c("undetermined", "high"), "undetermined")
        self.assertEqual(c("normal", "undetermined"), "undetermined")


class Baseline(unittest.TestCase):
    def setUp(self):
        self.store = uv_obs.ObsStore(make_rows("S", "UV-B", 2020, "2025-12-31", lambda d: 1.0 + (int(d[8:10]) % 5) * 0.1))

    def test_excludes_target_same_year_and_future(self):
        r = self.store.detect("S", "UV-B", "2025-07-15")
        b = self.store.baseline("S", "UV-B", "2025-07-15")
        self.assertTrue(all(d < "2025-01-01" for d in b["dates"]))
        self.assertEqual(r["historical_year_count"], 5)
        self.assertEqual(r["sample_count"], 31 * 5)

    def test_shift_years_leap(self):
        self.assertEqual(uv_obs.shift_years("2024-02-29", 1), "2023-02-28")
        self.assertEqual(uv_obs.shift_years("2024-02-29", 4), "2020-02-29")

    def test_too_few_years_is_undetermined(self):
        r = self.store.detect("S", "UV-B", "2021-07-15")
        self.assertEqual(r["final_result"], "undetermined")
        self.assertIn("과거 연도", r["undetermined_reason"])

    def test_given_value_is_judged_against_past_only(self):
        r = self.store.detect("S", "UV-B", "2025-07-15", value=9.0)
        self.assertEqual(r["final_result"], "high")
        self.assertEqual(r["observed_value"], 9.0)

    def test_other_station_and_variable_isolated(self):
        rows = make_rows("T", "UV-B", 2020, "2025-12-31", lambda d: 50.0) + make_rows("S", "UV-A", 2020, "2025-12-31", lambda d: 70.0)
        self.store.add_rows(rows)
        b = self.store.baseline("S", "UV-B", "2025-07-15")
        self.assertTrue(all(v < 2 for v in b["values"]))


class Snapshots(unittest.TestCase):
    HEAD = "#START7777\n  # YYMMDDHHMI   STN    UVB     UVA      EUV   UV-B  UV-A   TEMP1  TEMP2\n#        KST    ID\n"

    def snap(self, tm, lines):
        return {"tm": tm, "body": self.HEAD + "\n".join(f"{tm} {l}" for l in lines) + "\n#7777END\n"}

    def test_rejects_unknown_format(self):
        with self.assertRaises(ValueError):
            uv_obs.parse_snapshot("#START7777\n# TM STN X Y\n202501011200 1 2 3\n")

    def test_daily_rules(self):
        snaps = [self.snap(f"20250715{h}00", [
            f"108 {0.1 * (i + 1):.1f} {i + 1} -999.0 {i + 3} 1 25 25",
            f"132 {0.2 if i < 3 else -999} 1.0 -999.0 1 1 25 25",
            "13 0.3 0.000 0.0 4 -99.0 0 0",
        ]) for i, h in enumerate(["10", "11", "12", "13", "14"])]
        snaps.append(self.snap("202507151230", ["108 9 9 -999 9 1 0 0"]))
        rows = {(r["station_id"], r["variable"]): r for r in uv_obs.daily_rows(snaps, {"108": "서울"})}
        self.assertEqual(rows[("108", "UV-B")]["observed_value"], 0.3)
        self.assertEqual(rows[("108", "UV-A")]["observed_value"], 3.0)
        self.assertEqual(rows[("108", "UVI")]["observed_value"], 7.0)  # 최댓값
        self.assertEqual(rows[("132", "UV-B")]["quality_flag"], "missing")
        self.assertEqual(rows[("13", "UV-A")]["quality_flag"], "missing")
        self.assertIn("이름 미확인", rows[("13", "UV-B")]["station_name"])


class RealData(unittest.TestCase):
    """실제 관측 자료로 JavaScript 구현(UV_Health_Guide 브랜치) 결과와 같은지, 미래 자료 누수가 없는지 확인"""

    @classmethod
    def setUpClass(cls):
        if not os.path.exists(uv_obs.DAILY_CSV):
            raise unittest.SkipTest("data/uv_obs_daily.csv 없음 (tools/build_obs_daily.py 실행 필요)")
        cls.store = uv_obs.ObsStore.from_csv(stations=uv_obs.load_stations())
        # 옛 JavaScript 결과는 이상값(지수 15 초과) 필터 이전 것이라, 비교할 때만 필터를 끈 저장소를 씀
        cls.raw_store = uv_obs.ObsStore.from_csv(stations=uv_obs.load_stations(), plausibility=False)

    def test_real_impossible_values_never_judged_high(self):
        n = 0
        for (sid, var, iso), row in self.store.rows.items():
            if var == "UVI" and row["observed_value"] is not None and row["observed_value"] > uv_obs.UVI_MAX_PLAUSIBLE:
                self.assertEqual(self.store.detect(sid, var, iso)["final_result"], "undetermined")
                n += 1
        self.assertGreater(n, 0)

    def test_matches_javascript_results(self):
        path = os.path.join(HERE, "fixtures", "js_results_sample.csv")
        n = 0
        with open(path, encoding="utf-8") as f:
            expected = list(csv.DictReader(f))
        for r in expected:
            p = self.raw_store.detect(r["station_id"], r["uv_variable"], r["date"])
            with self.subTest(station=r["station_id"], var=r["uv_variable"], date=r["date"]):
                for k in ("z_score_result", "iqr_result", "final_result", "baseline_period", "undetermined_reason"):
                    self.assertEqual(p[k], r[k])
                for k in ("sample_count", "historical_year_count", "baseline_window_days"):
                    self.assertEqual(p[k], int(r[k]))
                for k in ("historical_mean", "historical_std", "z_score", "iqr_lower_bound", "iqr_upper_bound"):
                    if r[k] == "":
                        self.assertIsNone(p[k])
                    else:
                        self.assertAlmostEqual(p[k], float(r[k]), delta=6e-7)
            n += 1
        self.assertGreater(n, 250)

    def test_no_future_leakage(self):
        for sid, var, iso in [("108", "UV-B", "2025-07-15"), ("165", "UVI", "2026-12-09"), ("13", "UV-A", "2024-01-03")]:
            b = self.store.baseline(sid, var, iso)
            target = uv_obs.day_number(iso)
            self.assertTrue(all(target - uv_obs.day_number(d) > b["window_days"] for d in b["dates"]))

    def test_region_station_map_covers_17_regions(self):
        self.assertEqual(len(uv_obs.REGION_STATION), 17)
        for area, (sid, _note) in uv_obs.REGION_STATION.items():
            self.assertIn((sid, "UVI"), self.store.series, area)


class Plausibility(unittest.TestCase):
    """자외선지수 15 초과(물리적으로 불가능) 날은 판정·평년 계산에서 제외"""

    def store(self, bad_iso="2020-06-15", bad=33.4):
        rows = make_rows("900", "UVI", 2016, "2020-12-31", lambda iso: bad if iso == bad_iso else 6.0 + (int(iso[8:10]) % 3) * 0.3)
        rows += make_rows("900", "UV-B", 2016, "2020-12-31", lambda iso: 0.5)
        return uv_obs.ObsStore(rows)

    def test_impossible_uvi_is_suspect_not_high(self):
        r = self.store().detect("900", "UVI", "2020-06-15")
        self.assertEqual(r["quality_flag"], "suspect")
        self.assertEqual(r["final_result"], "undetermined")
        self.assertIn("15", r["undetermined_reason"])

    def test_same_day_other_variables_also_suspect(self):
        r = self.store().detect("900", "UV-B", "2020-06-15")
        self.assertEqual(r["quality_flag"], "suspect")

    def test_impossible_value_left_out_of_baseline(self):
        s = self.store(bad_iso="2019-06-15")
        b = s.baseline("900", "UVI", "2020-06-15")
        self.assertNotIn(33.4, b["values"])

    def test_low_absolute_high_note(self):
        rows = make_rows("901", "UVI", 2016, "2020-12-31", lambda iso: 1.0 + (int(iso[8:10]) % 3) * 0.1)
        r = uv_obs.ObsStore(rows).detect("901", "UVI", "2020-01-15", value=2.5)
        self.assertEqual(r["final_result"], "high")
        self.assertTrue(any("위험하다는 뜻은 아닙니다" in x for x in r["reasons"]))


if __name__ == "__main__":
    unittest.main()
