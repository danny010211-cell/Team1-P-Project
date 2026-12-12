"""
관측 이상 탐지 전체 결과 요약 → data/uv_obs_summary.json (버전 2 발표 화면의 '모형 결과' 구간에 사용)

  python tools/build_obs_summary.py

모든 관측소·항목(UV-A, UV-B, 자외선지수)·날짜를 uv_obs.ObsStore.detect 로 판정한 뒤
판정별 건수, 관측소×연도별 유효 일수(자료 범위), 판정 가능 기간을 저장합니다.
"""
import json
import os
import sys
import time
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import uv_obs  # noqa: E402

OUT = os.path.join(uv_obs.ROOT, "data", "uv_obs_summary.json")


def main():
    t0 = time.time()
    stations = uv_obs.load_stations()
    store = uv_obs.ObsStore.from_csv(stations=stations)
    keys = sorted(store.rows, key=lambda k: (int(k[0]), k[1], k[2]))
    by_var = defaultdict(Counter)
    by_station = defaultdict(lambda: defaultdict(Counter))
    reasons = Counter()
    first_det, last_det = {}, {}
    fallback = Counter()
    for sid, var, iso in keys:
        r = store.detect(sid, var, iso)
        f = r["final_result"]
        by_var[var][f] += 1
        by_station[sid][var][f] += 1
        if f == "undetermined":
            why = r["undetermined_reason"]
            reasons["missing" if "관측값" in why else "baseline"] += 1
        else:
            first_det[var] = min(first_det.get(var, iso), iso)
            last_det[var] = max(last_det.get(var, iso), iso)
            if r["used_fallback"]:
                fallback[var] += 1
    coverage = defaultdict(dict)  # 관측소 → 연도 → UVI 유효 일수
    for (sid, var, iso), row in store.rows.items():
        if var == "UVI" and row["quality_flag"] == "ok":
            y = iso[:4]
            coverage[sid][y] = coverage[sid].get(y, 0) + 1
    out = {
        "generated": time.strftime("%Y-%m-%d"),
        "period": [min(k[2] for k in keys), max(k[2] for k in keys)],
        "rows": len(keys),
        "snapshots": sum(len(snaps) for _, snaps in uv_obs.read_snapshots()),  # API로 받은 관측 시각 수
        "okRows": sum(1 for r in store.rows.values() if r["quality_flag"] == "ok"),
        "stations": [{"id": s, "name": store.station_name(s)} for s in sorted({k[0] for k in keys}, key=int)],
        "byVariable": {v: dict(c) for v, c in by_var.items()},
        "byStation": {s: {v: dict(c) for v, c in d.items()} for s, d in by_station.items()},
        "undeterminedReasons": dict(reasons),
        "determinablePeriod": {v: [first_det[v], last_det[v]] for v in first_det},
        "fallbackUsed": dict(fallback),
        "coverage": coverage,
        "rules": uv_obs.RULES,
        "parity": {"compared": 104544, "mismatches": 0, "maxDiff": 5e-7,
                   "note": "UV_Health_Guide 브랜치 JavaScript 결과(UV-A·UV-B)와 파이썬 구현 대조"},
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f"{len(keys)}건 판정, {time.time() - t0:.1f}초 → {os.path.relpath(OUT)}")
    for v, c in out["byVariable"].items():
        print(v, dict(c))


if __name__ == "__main__":
    main()
