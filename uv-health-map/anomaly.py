"""
자외선 '평년 대비 이상' 탐지 모형

절대 위험도(오늘 자외선지수가 몇 단계인가)와는 별개로,
'이 지역·이 시기의 평소 값과 비교해 얼마나 이례적인가'를 계산한다.

방법 (지역 × 월 단위 기후값 기준)
  1) 평년값: 과거 일최대 자외선지수의 평균(mean), 표준편차(sd), 분위수(p10, p50, p90)
  2) 표준점수  z = (오늘 예보 일최대 UVI - mean) / sd
  3) 백분위:  과거 표본이 있으면 경험적 백분위, 없으면 정규분포 근사
  4) 판정:    |z| < 1 평년 수준 / 1 ≤ |z| < 2 평년보다 높음·낮음 / |z| ≥ 2 이례적으로 높음·낮음
"""
import csv
import json
import math
import os
import threading

LABELS = [
    (2.0, "이례적으로 높음", "very_high"),
    (1.0, "평년보다 높음", "high"),
    (-1.0, "평년 수준", "normal"),
    (-2.0, "평년보다 낮음", "low"),
    (-math.inf, "이례적으로 낮음", "very_low"),
]


def normal_cdf(z):
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


class AnomalyDetector:
    def __init__(self, path):
        self.path = path
        with open(path, encoding="utf-8") as f:
            self.data = json.load(f)

    def meta(self):
        return {k: v for k, v in self.data.items() if k != "regions"}

    def evaluate(self, area_no, day, uvi):
        if uvi is None:
            return None
        month = str(int(day[5:7]))
        normal = self.data["regions"].get(area_no, {}).get(month)
        if not normal:
            return None
        sd = max(normal["sd"], 0.5)  # 표준편차가 너무 작으면 과민 반응하므로 하한
        z = (uvi - normal["mean"]) / sd
        samples = normal.get("samples")
        if samples:
            pct = 100.0 * sum(1 for s in samples if s <= uvi) / len(samples)
        else:
            pct = 100.0 * normal_cdf(z)
        label, key = next((lab, k) for th, lab, k in LABELS if z >= th)
        return {
            "z": round(z, 2),
            "percentile": round(pct, 1),
            "diff": round(uvi - normal["mean"], 1),
            "label": label,
            "key": key,
            "normal": {k: normal[k] for k in ("mean", "sd", "p10", "p50", "p90", "n") if k in normal},
            "month": int(month),
            "source": self.data.get("source"),
        }


_lock = threading.Lock()
_seen = set()


def record_history(path, area_no, day, uvi, issued):
    """조회한 예보 일최대값을 누적 저장 → 나중에 build_normals.py 입력으로 재사용 가능."""
    if uvi is None:
        return
    key = (area_no, day, issued)
    with _lock:
        if key in _seen:
            return
        _seen.add(key)
        new = not os.path.exists(path)
        with open(path, "a", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            if new:
                w.writerow(["areaNo", "date", "uv_max", "issued", "kind"])
            w.writerow([area_no, day, uvi, issued, "forecast"])
