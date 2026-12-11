"""
기상청 API허브 자외선 관측 원본 → 관측 일자료 CSV

  python tools/build_obs_daily.py
    입력: data/raw/kma_uv_obs/snapshots/*.jsonl  (tools/collect_uv_obs.py 가 받은 원본)
    출력: data/uv_obs_daily.csv  (UV-A, UV-B, UVI 하루 값 + 품질 표시)

하루 값 규칙은 uv_obs.py 맨 위 설명 참고.
"""
import csv
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import uv_obs  # noqa: E402

COLUMNS = ["date", "station_id", "station_name", "variable", "observed_value", "unit",
           "source", "collected_at", "quality_flag", "valid_snapshots"]


def main():
    stations = uv_obs.load_stations()
    names = {k: v["name"] for k, v in stations.items()}
    rows, n_snap = [], 0
    for _path, snaps in uv_obs.read_snapshots():
        n_snap += len(snaps)
        collected = max((s.get("collected_at", "") for s in snaps), default="")
        rows.extend(uv_obs.daily_rows(snaps, names, collected))
    rows.sort(key=lambda r: (int(r["station_id"]), r["date"], r["variable"]))
    with open(uv_obs.DAILY_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS)
        w.writeheader()
        for r in rows:
            r = dict(r)
            r["observed_value"] = "" if r["observed_value"] is None else repr(r["observed_value"]) if r["variable"] != "UVI" else f"{r['observed_value']:g}"
            w.writerow(r)
    ok = sum(1 for r in rows if r["quality_flag"] == "ok")
    print(f"원본 {n_snap}개 시각 → 일자료 {len(rows)}행 (유효 {ok}, 결측 {len(rows) - ok}), 지점 {len({r['station_id'] for r in rows})}곳")
    print(f"저장: {os.path.relpath(uv_obs.DAILY_CSV)}")


if __name__ == "__main__":
    main()
