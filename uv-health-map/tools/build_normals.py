"""
평년값(기후값) 파일 data/uv_normals.json 생성기

사용법
  1) 실제 관측 자료로 만들기 (권장)
     python tools/build_normals.py --csv 관측자료.csv [--csv 추가자료.csv ...]
     CSV 열: areaNo,date,uv_max   (date = YYYY-MM-DD, uv_max = 그날의 일최대 자외선지수)
     - 기상자료개방포털(data.kma.go.kr) > 기상관측 > 자외선 관측자료를 내려받아
       지점 → 시도 areaNo 로 바꾸고, 일별 최대값으로 정리해 넣으면 된다.
     - 서버가 쌓는 data/uv_history.csv 도 같은 열을 가지므로 그대로 넣을 수 있다.

  2) 임시 평년값 만들기 (관측 자료 확보 전 화면 시연용)
     python tools/build_normals.py --provisional
     - 서울 기준 월별 일최대 자외선지수의 대략적인 기후값에 위도 보정을 한 '예시값'이다.
     - 화면에 '임시 평년값' 배지가 표시되며, 발표 전 반드시 실제 관측값으로 교체할 것.
"""
import argparse
import csv
import json
import os
import statistics
import sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
OUT = os.path.join(ROOT, "data", "uv_normals.json")

# server.py 의 REGIONS 와 동일한 지역 (위도만 사용)
REGION_LAT = {
    "1100000000": 37.57, "2600000000": 35.18, "2700000000": 35.87, "2800000000": 37.46,
    "2900000000": 35.16, "3000000000": 36.35, "3100000000": 35.54, "3611000000": 36.48,
    "4100000000": 37.26, "5100000000": 37.88, "4300000000": 36.64, "4400000000": 36.66,
    "5200000000": 35.82, "4600000000": 34.82, "4700000000": 36.57, "4800000000": 35.24,
    "5000000000": 33.50,
}

# 서울 기준 월별 일최대 UVI 대략값(예시)과 변동폭(예시)
SEOUL_MEAN = [2.2, 3.2, 4.8, 6.3, 7.5, 8.0, 7.8, 7.9, 6.5, 4.6, 2.8, 2.0]
SEOUL_SD = [0.8, 1.0, 1.4, 1.7, 1.9, 2.3, 2.6, 2.4, 1.9, 1.4, 1.0, 0.8]


def quantile(sorted_vals, q):
    if not sorted_vals:
        return None
    pos = (len(sorted_vals) - 1) * q
    lo, hi = int(pos), min(int(pos) + 1, len(sorted_vals) - 1)
    return round(sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (pos - lo), 2)


def build_from_csv(paths):
    groups = defaultdict(list)
    for p in paths:
        with open(p, encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                if row.get("kind") == "forecast" and "--include-forecast" not in sys.argv:
                    continue  # 예보값은 평년값 산출에서 기본 제외 (관측값만 사용)
                try:
                    groups[(row["areaNo"], int(row["date"][5:7]))].append(float(row["uv_max"]))
                except (KeyError, ValueError):
                    continue
    regions = defaultdict(dict)
    for (area, month), vals in groups.items():
        vals.sort()
        regions[area][str(month)] = {
            "mean": round(statistics.fmean(vals), 2),
            "sd": round(statistics.stdev(vals), 2) if len(vals) > 1 else 1.0,
            "p10": quantile(vals, 0.1), "p50": quantile(vals, 0.5), "p90": quantile(vals, 0.9),
            "n": len(vals),
            "samples": vals,
        }
    return {
        "source": "observed",
        "description": "관측 자료 기반 지역×월 일최대 자외선지수 기후값",
        "inputs": [os.path.basename(p) for p in paths],
        "window": "month",
        "regions": regions,
    }


def build_provisional():
    regions = {}
    for area, lat in REGION_LAT.items():
        factor = 1 + 0.035 * (37.57 - lat)  # 남쪽일수록 약간 높게 (위도 1도당 약 3.5%)
        regions[area] = {}
        for m in range(12):
            mean = round(SEOUL_MEAN[m] * factor, 2)
            sd = round(SEOUL_SD[m] * factor, 2)
            regions[area][str(m + 1)] = {
                "mean": mean, "sd": sd,
                "p10": round(max(0, mean - 1.2816 * sd), 2), "p50": mean, "p90": round(mean + 1.2816 * sd, 2),
                "n": 0,
            }
    return {
        "source": "provisional",
        "description": "임시 평년값(예시): 서울 기준 월별 대략값 + 위도 보정. 실제 관측 자료로 교체 필요",
        "window": "month",
        "regions": regions,
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", action="append", default=[])
    ap.add_argument("--provisional", action="store_true")
    ap.add_argument("--include-forecast", action="store_true", help="uv_history.csv 의 예보값도 포함")
    a = ap.parse_args()
    if a.provisional:
        out = build_provisional()
    elif a.csv:
        out = build_from_csv(a.csv)
    else:
        ap.error("--csv 또는 --provisional 중 하나를 지정하세요")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f"저장: {OUT}  (source={out['source']}, 지역 {len(out['regions'])}개)")
