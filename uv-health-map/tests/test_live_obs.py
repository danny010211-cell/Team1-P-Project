"""최근 관측 실시간 보충(ensure_obs_day) 테스트 (네트워크 사용 안 함)

  python -m unittest tests.test_live_obs -v
"""
import os
import sys
import unittest
from datetime import datetime
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import server  # noqa: E402
import uv_obs  # noqa: E402

KST = server.KST


def snapshot(tm, uvi="1.0"):
    body = ("#START7777\n# YYMMDDHHMI   STN    UVB     UVA      EUV   UV-B  UV-A   TEMP1  TEMP2       \n"
            f"{tm}   108   0.050   0.400   -999.0   {uvi}   0.2    5.0   5.0\n#7777END\n")
    return {"tm": tm, "body": body}


def stored_rows(dates):
    return [{"date": d, "station_id": "108", "station_name": "서울", "variable": "UVI", "observed_value": 1.0,
             "unit": "지수", "source": "t", "collected_at": "", "quality_flag": "ok", "valid_snapshots": 5} for d in dates]


class EnsureObsDay(unittest.TestCase):
    def setUp(self):
        self.store = uv_obs.ObsStore(stations={})
        self.store.add_rows(stored_rows(["2026-12-08", "2026-12-09"]))
        self.fetched = []

        def fake_fetch(tm):
            self.fetched.append(tm)
            return snapshot(tm)

        self.patches = [
            mock.patch.object(server, "OBS", self.store),
            mock.patch.object(server, "OBS_STORED_LAST", "2026-12-09", create=True),
            mock.patch.object(server, "KMA_KEY", "test"),
            mock.patch.object(server, "fetch_kma_snapshot", side_effect=fake_fetch),
            mock.patch.object(server, "now_kst", return_value=datetime(2026, 12, 13, 16, 0, tzinfo=KST)),
            mock.patch.dict(server._live_fail, clear=True),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def value(self, iso):
        return (self.store.rows.get(("108", "UVI", iso)) or {}).get("observed_value")

    def test_earlier_gap_filled_after_later_date(self):
        # 12일을 먼저 보충한 뒤에도 그 앞의 빈 날짜(10일)는 받아 와야 한다
        server.ensure_obs_day("2026-12-12")
        self.assertEqual(self.value("2026-12-12"), 1.0)
        self.fetched.clear()
        server.ensure_obs_day("2026-12-10")
        self.assertEqual(len(self.fetched), 5)
        self.assertEqual(self.value("2026-12-10"), 1.0)

    def test_stored_dates_not_refetched(self):
        server.ensure_obs_day("2026-12-09")
        self.assertEqual(self.fetched, [])

    def test_filled_date_not_refetched(self):
        server.ensure_obs_day("2026-12-12")
        self.fetched.clear()
        server.ensure_obs_day("2026-12-12")
        self.assertEqual(self.fetched, [])

    def test_window_counts_from_stored_end(self):
        # 저장 자료 끝(12-09)에서 14일보다 먼 날짜는 받지 않음 — 보충한 날짜가 기준을 늘리지 않음
        server.ensure_obs_day("2026-12-12")
        self.fetched.clear()
        with mock.patch.object(server, "now_kst", return_value=datetime(2027, 1, 30, 16, 0, tzinfo=KST)):
            server.ensure_obs_day("2026-12-25")
        self.assertEqual(self.fetched, [])

    def test_today_before_15h_skipped(self):
        with mock.patch.object(server, "now_kst", return_value=datetime(2026, 12, 13, 11, 0, tzinfo=KST)):
            server.ensure_obs_day("2026-12-13")
        self.assertEqual(self.fetched, [])


if __name__ == "__main__":
    unittest.main()
