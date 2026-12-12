"""버전 2(발표용 화면)가 쓰는 서버 기능 테스트 (네트워크 사용 안 함)

  python -m unittest discover -s tests -v
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Summary(unittest.TestCase):
    def test_summary_matches_daily_file(self):
        s = server.obs_summary()
        for k in ("period", "rows", "okRows", "snapshots", "stations", "byVariable", "coverage", "parity"):
            self.assertIn(k, s)
        self.assertEqual(s["rows"], len(server.OBS.rows))  # 요약이 현재 하루 값 파일과 같은 자료로 만들어졌는지
        for v, counts in s["byVariable"].items():
            self.assertEqual(sum(counts.values()), sum(1 for k in server.OBS.rows if k[1] == v))

    def test_v2_files_exist(self):
        for f in ("index.html", "app.js", "style.css"):
            self.assertTrue(os.path.exists(os.path.join(ROOT, "static", "v2", f)), f)


class Samples(unittest.TestCase):
    def test_samples_are_the_baseline(self):
        r = server.obs_anomaly("108", "UV-B", "2024-01-25", with_samples=True)
        self.assertEqual(r["final_result"], "high")
        self.assertEqual(len(r["samples"]), r["sample_count"])
        m = sum(r["samples"]) / len(r["samples"])
        self.assertAlmostEqual(m, r["historical_mean"], places=3)
        self.assertNotIn("samples", server.obs_anomaly("108", "UV-B", "2024-01-25"))


if __name__ == "__main__":
    unittest.main()
