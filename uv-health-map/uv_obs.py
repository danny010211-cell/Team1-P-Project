"""
기상청 API허브 자외선 관측 자료 기반 이상 탐지 (Z-score + IQR)

질문: "이 날의 값은 같은 관측소의 과거 같은 시기와 비교해 통계적으로 이례적인가?"
  - 기상청 예보를 대신하거나 자외선을 예측하는 모형이 아닙니다.
  - '이상 후보'는 통계적으로 드문 값이라는 뜻일 뿐, 건강 위험이나 측정 오류를 뜻하지 않습니다.

자료 (data/raw/kma_uv_obs/snapshots/*.jsonl → tools/build_obs_daily.py → data/uv_obs_daily.csv)
  - 기상청 API허브 kma_sfctm_uv.php: 10분 관측, 한 번 호출 = 한 시각의 전 지점
  - 매일 10·11·12·13·14시 정각 5개 시각을 받아 하루 값을 만듭니다. 유효값이 4개 미만이면 결측.
      UV-A : UVA(J/cm2/10min) 5개 평균
      UV-B : UVB(MED/10min, 홍반 자외선) 5개 평균
      UVI  : UV-B 자외선지수 5개 중 최댓값 (기상청 예보 일최대 자외선지수와 비교하는 데 사용)
  - UV-A 지수가 -99 이면 UV-A 미측정(2017년 이전)으로 보고 결측 처리합니다.

정상 기준 (같은 관측소·같은 변수)
  - k년 전(k≥1) 같은 날짜 ±15일 관측값. 대상 날짜와 그 이후 자료는 어떤 경우에도 넣지 않습니다.
  - 유효 표본 30개 미만, 또는 표본 7개 이상인 과거 연도가 2개 미만이면 '판정 보류'.
  - ±15일로 부족할 때만 ±30일을 쓰고 결과에 기록합니다.
판정
  - Z-score = (값 - 과거 평균) / 과거 표본 표준편차(n-1),  |Z| ≥ 2 → 이상 후보 (주 방법)
  - IQR: Q1 - 1.5·IQR 미만 또는 Q3 + 1.5·IQR 초과 → 이상 후보 (보조 방법)
    사분위수는 선형 보간(Hyndman & Fan type 7 = R 기본값, NumPy 'linear', Excel QUARTILE.INC)
  - 최종: 두 방법이 같으면 그 결과, 다르면 '방법 간 불일치', 한쪽이라도 판정 불가면 '판정 보류'

이 파일은 UV_Health_Guide 브랜치의 public/js/lib/normalRange.js · anomalyDetection.js 를 파이썬으로 옮긴 것이며,
tests/test_uv_obs.py 가 두 구현의 결과가 같은지 대조합니다.
"""
import bisect
import csv
import glob
import json
import math
import os
import re
from datetime import date as _date, timedelta

ROOT = os.path.dirname(os.path.abspath(__file__))
RAW_DIR = os.path.join(ROOT, "data", "raw", "kma_uv_obs")
DAILY_CSV = os.path.join(ROOT, "data", "uv_obs_daily.csv")

SOURCE_ID = "KMA_APIHUB_UV_OBS"
SAMPLE_HOURS = (10, 11, 12, 13, 14)
MIN_VALID_SNAPSHOTS = 4

VARIABLES = {
    "UV-A": {"key": "UV-A", "label": "UV-A 한낮 평균(10~14시)", "unit": "J/cm2/10min", "digits": 3},
    "UV-B": {"key": "UV-B", "label": "UV-B 한낮 평균(10~14시)", "unit": "MED/10min", "digits": 3},
    "UVI": {"key": "UVI", "label": "관측 자외선지수 한낮 최댓값(10~14시)", "unit": "지수", "digits": 1},
}

RULES = {
    "window_days": 15,
    "fallback_window_days": 30,
    "min_samples": 30,
    "min_years": 2,
    "min_samples_per_year": 7,
    "max_years_back": 30,
    "z_threshold": 2.0,
    "iqr_k": 1.5,
}

METHOD_LABELS = {"normal": "정상 범위", "high": "높은 이상 후보", "low": "낮은 이상 후보", "undetermined": "판정 보류"}
FINAL_LABELS = {
    "normal": "정상",
    "high": "높은 이상 후보",
    "low": "낮은 이상 후보",
    "discordant": "이상 후보(방법 간 불일치)",
    "undetermined": "판정 보류",
}
CAUTION = "통계적으로 드문 값이라는 뜻이며, 건강 위험이나 측정 오류를 뜻하지는 않습니다. 날씨(구름·적설)와 장비 상태를 함께 확인해야 합니다."

# 물리적으로 가능한 최대 자외선지수. 국내 관측 최고는 약 12, 전 세계 극값도 20 안팎이라 15를 넘으면 장비 오류로 봅니다.
# 이런 날은 같은 날 UV-A·UV-B까지 '의심(suspect)'으로 표시하고 판정과 평년 계산에서 뺍니다. (소논문 전처리와 같은 기준)
UVI_MAX_PLAUSIBLE = 15.0
SUSPECT_REASON = f"이 날 관측 자외선지수가 {UVI_MAX_PLAUSIBLE:g}를 넘어 물리적으로 가능한 범위를 벗어났습니다(장비 오류 의심). 판정과 평년 계산에서 뺐습니다."
LOW_GRADE_NOTE = "평년보다 높지만 절대 수치는 '낮음~보통' 등급입니다. 평소보다 강하다는 뜻일 뿐 위험하다는 뜻은 아닙니다."

_MISSING = {-999.0, -99.9, -99.0, -9999.0}
_HEADER = re.compile(r"#\s*YYMMDDHHMI\s+STN\s+UVB\s+UVA\s+EUV\s+UV-B\s+UV-A\s+TEMP1\s+TEMP2")
_ORDER = ("TM", "STN", "UVB", "UVA", "EUV", "UVI_B", "UVI_A", "TEMP1", "TEMP2")


# ---------------------------------------------------------------- 원본 응답 → 하루 값
def parse_snapshot(text):
    """kma_sfctm_uv.php 한 시각 응답 → [{TM, STN, UVB, UVA, ...}]. 열 구성이 다르면 오류."""
    if not _HEADER.search(text):
        raise ValueError("자외선 관측 응답의 열 구성이 확인된 형식과 다릅니다. help=1 로 다시 확인하세요.")
    rows = []
    for line in text.splitlines():
        if not re.match(r"^\d{12}\s", line):
            continue
        cells = line.split()
        rows.append({k: (cells[i] if i < len(cells) else "") for i, k in enumerate(_ORDER)})
    return rows


def _valid(text):
    try:
        n = float(text)
    except (TypeError, ValueError):
        return None
    if text == "" or not math.isfinite(n) or n in _MISSING or n < 0:
        return None
    return n


def snapshot_value(row, variable):
    if variable == "UV-A":
        if _valid_num(row.get("UVI_A")) == -99:
            return None
        return _valid(row.get("UVA", ""))
    if variable == "UV-B":
        return _valid(row.get("UVB", ""))
    return _valid(row.get("UVI_B", ""))


def _valid_num(text):
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def _js_round4(x):
    # JS Math.round(x * 10000) / 10000 과 같은 반올림 (0.5는 올림)
    return math.floor(x * 10000 + 0.5) / 10000


def daily_rows(snapshots, station_names=None, collected_at=""):
    """[{tm, body}] → 하루 단위 행. 같은 지점·시각에 서로 다른 값이 오면 그 시각은 쓰지 않습니다."""
    station_names = station_names or {}
    groups = {}
    conflicts = set()
    for s in snapshots:
        tm = s["tm"]
        hour = int(tm[8:10])
        if hour not in SAMPLE_HOURS or tm[10:12] != "00":
            continue
        for row in parse_snapshot(s["body"]):
            if row["TM"] != tm:
                continue
            day = f"{tm[0:4]}-{tm[4:6]}-{tm[6:8]}"
            for var in VARIABLES:
                key = (row["STN"], day, var)
                g = groups.setdefault(key, {})
                v = snapshot_value(row, var)
                if hour in g and g[hour] != v:
                    conflicts.add(key + (hour,))
                g[hour] = v
    out = []
    for (stn, day, var), g in groups.items():
        vals = [v for h, v in g.items() if v is not None and (stn, day, var, h) not in conflicts]
        ok = len(vals) >= MIN_VALID_SNAPSHOTS
        if not ok:
            value = None
        elif var == "UVI":
            value = max(vals)
        else:
            value = _js_round4(sum(vals) / len(vals))
        out.append({
            "date": day,
            "station_id": stn,
            "station_name": station_names.get(stn, f"지점 {stn} (이름 미확인)"),
            "variable": var,
            "observed_value": value,
            "unit": VARIABLES[var]["unit"],
            "source": SOURCE_ID,
            "collected_at": collected_at,
            "quality_flag": "ok" if ok else "missing",
            "valid_snapshots": len(vals),
        })
    out.sort(key=lambda r: (int(r["station_id"]), r["date"], r["variable"]))
    return out


def parse_station_info(text):
    """stn_inf.php 응답 → {지점번호: {name, lon, lat, ht}} (한글 이름은 한글이 들어 있는 첫 칸)"""
    if "STN_KO" not in text:
        return {}
    out = {}
    for line in text.splitlines():
        if line.strip().startswith("#"):
            continue
        cells = line.split()
        if not cells or not cells[0].isdigit():
            continue
        name = next((c for c in cells if re.search(r"[가-힣]", c)), None)
        if not name:
            continue
        try:
            out[cells[0]] = {"name": name, "lon": float(cells[1]), "lat": float(cells[2])}
        except (IndexError, ValueError):
            out[cells[0]] = {"name": name}
    return out


def load_stations(raw_dir=RAW_DIR):
    stations = {}
    for inf in ("SFC", "UV"):  # 자외선 지점 목록의 정보를 우선
        p = os.path.join(raw_dir, f"stations_{inf}.txt")
        if os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                stations.update(parse_station_info(f.read()))
    return stations


def read_snapshots(raw_dir=RAW_DIR):
    for path in sorted(glob.glob(os.path.join(raw_dir, "snapshots", "*.jsonl"))):
        with open(path, encoding="utf-8") as f:
            snaps = [json.loads(line) for line in f if line.strip()]
        yield path, snaps


# ---------------------------------------------------------------- 기초 통계
def mean(values):
    return sum(values) / len(values) if values else float("nan")


def sample_std(values):
    if len(values) < 2:
        return float("nan")
    m = mean(values)
    return math.sqrt(sum((v - m) ** 2 for v in values) / (len(values) - 1))


def quantile(values, p):
    """선형 보간 분위수 (type 7). p는 0~1"""
    if not values:
        return float("nan")
    x = sorted(values)
    h = (len(x) - 1) * p
    lo = math.floor(h)
    hi = min(lo + 1, len(x) - 1)
    return x[lo] + (h - lo) * (x[hi] - x[lo])


def z_score_test(value, baseline, threshold=RULES["z_threshold"]):
    m = mean(baseline)
    sd = sample_std(baseline)
    if not math.isfinite(sd) or sd == 0:
        return {"mean": m, "std": sd, "z": None, "result": "undetermined",
                "reason": "과거 표준편차가 0이거나 계산할 수 없어 Z-score 판정을 하지 않았습니다."}
    z = (value - m) / sd
    result = "high" if z >= threshold else "low" if z <= -threshold else "normal"
    return {"mean": m, "std": sd, "z": z, "result": result, "reason": None}


def iqr_test(value, baseline, k=RULES["iqr_k"]):
    q1 = quantile(baseline, 0.25)
    q3 = quantile(baseline, 0.75)
    if not (math.isfinite(q1) and math.isfinite(q3)):
        return {"q1": q1, "q3": q3, "lower": None, "upper": None, "result": "undetermined", "reason": "사분위수를 계산할 수 없습니다."}
    iqr = q3 - q1
    lower = q1 - k * iqr
    upper = q3 + k * iqr
    result = "high" if value > upper else "low" if value < lower else "normal"
    return {"q1": q1, "q3": q3, "lower": lower, "upper": upper, "result": result, "reason": None}


def combine(z_result, iqr_result):
    if "undetermined" in (z_result, iqr_result):
        return "undetermined"
    if z_result == iqr_result:
        return z_result
    return "discordant"


# ---------------------------------------------------------------- 정상 기준
def day_number(iso):
    return _date.fromisoformat(iso).toordinal()


def _iso(n):
    return _date.fromordinal(n).isoformat()


def _is_leap(y):
    return (y % 4 == 0 and y % 100 != 0) or y % 400 == 0


def shift_years(iso, k):
    """k년 전 같은 날짜. 2월 29일은 평년이면 2월 28일."""
    y = int(iso[0:4]) - k
    md = iso[5:]
    if md == "02-29" and not _is_leap(y):
        md = "02-28"
    return f"{y:04d}-{md}"


class ObsStore:
    """관측 일자료 보관 + 판정. station|variable 별 날짜순 시계열을 이분 탐색으로 씁니다."""

    def __init__(self, rows=(), stations=None, plausibility=True):
        self.stations = stations or {}
        self.plausibility = plausibility  # False: 이상값 필터 없이 원래 알고리즘만(옛 JavaScript 결과와 비교하는 테스트용)
        self.rows = {}  # (station, variable, date) → row
        self.series = {}  # (station, variable) → ([day], [date], [value])
        self.add_rows(rows)

    def add_rows(self, rows):
        changed = set()
        rows = list(rows)
        if not hasattr(self, "suspect_days"):
            self.suspect_days = set()
        new_bad = {(r["station_id"], r["date"]) for r in rows
                   if self.plausibility and r["variable"] == "UVI" and r["quality_flag"] == "ok" and r["observed_value"] is not None
                   and r["observed_value"] > UVI_MAX_PLAUSIBLE}
        self.suspect_days |= new_bad
        if new_bad:  # 이미 들어 있는 같은 날 자료도 의심으로 바꿈
            for key, r in list(self.rows.items()):
                if (key[0], key[2]) in new_bad and r["quality_flag"] == "ok":
                    self.rows[key] = dict(r, quality_flag="suspect")
                    changed.add((key[0], key[1]))
        for r in rows:
            if (r["station_id"], r["date"]) in self.suspect_days and r["quality_flag"] == "ok":
                r = dict(r, quality_flag="suspect")
            key = (r["station_id"], r["variable"], r["date"])
            prev = self.rows.get(key)
            if prev and prev["quality_flag"] == "ok" and r["quality_flag"] != "ok":
                continue  # 이미 있는 유효값을 결측으로 덮어쓰지 않음
            self.rows[key] = r
            changed.add((r["station_id"], r["variable"]))
        if not changed:
            return
        by_series = {sv: [] for sv in changed}
        for (s, v, d), r in self.rows.items():
            lst = by_series.get((s, v))
            if lst is not None and r["quality_flag"] == "ok" and r["observed_value"] is not None:
                lst.append((day_number(d), d, r["observed_value"]))
        for sv, items in by_series.items():
            items.sort()
            self.series[sv] = ([i[0] for i in items], [i[1] for i in items], [i[2] for i in items])

    @classmethod
    def from_csv(cls, path=DAILY_CSV, stations=None, plausibility=True):
        rows = []
        names = {}
        with open(path, encoding="utf-8") as f:
            for r in csv.DictReader(f):
                v = r.get("observed_value", "")
                sid = r["station_id"]
                names.setdefault(sid, r.get("station_name", sid))
                # 판정에 필요한 항목만 메모리에 둠 (배포 서버 메모리 절약)
                rows.append({"date": r["date"], "station_id": sid, "variable": r["variable"],
                             "observed_value": float(v) if v not in ("", None) else None,
                             "quality_flag": r["quality_flag"]})
        store = cls(rows, stations, plausibility)
        store.names = names
        return store

    def station_name(self, station_id):
        s = self.stations.get(station_id)
        if s:
            return s["name"]
        names = getattr(self, "names", {})
        if station_id in names:
            return names[station_id]
        for (st, _v, _d), r in self.rows.items():
            if st == station_id:
                return r.get("station_name", station_id)
        return station_id

    def last_date(self, station_id=None, variable=None):
        """가장 최근 유효 관측 날짜"""
        dates = [ser[1][-1] for (s, v), ser in self.series.items()
                 if ser[1] and (station_id is None or s == station_id) and (variable is None or v == variable)]
        return max(dates) if dates else None

    def collect(self, station_id, variable, iso, window_days, max_years_back):
        days, dates, values = self.series.get((station_id, variable), ([], [], []))
        samples, windows = [], []
        if not days:
            return samples, windows
        target = day_number(iso)
        first_year = int(dates[0][0:4])
        max_k = min(max_years_back, int(iso[0:4]) - first_year + 1)
        seen = set()
        for k in range(1, max_k + 1):
            c = day_number(shift_years(iso, k))
            lo_day = c - window_days
            hi_day = min(c + window_days, target - 1)  # 대상 날짜와 미래는 어떤 경우에도 제외
            picked = []
            i = bisect.bisect_left(days, lo_day)
            while i < len(days) and days[i] <= hi_day:
                if days[i] not in seen:
                    seen.add(days[i])
                    picked.append((dates[i], values[i]))
                i += 1
            if picked:
                samples.extend(picked)
                windows.append({"years_back": k, "from": _iso(lo_day), "to": _iso(c + window_days), "count": len(picked)})
        samples.sort(key=lambda s: s[0])
        windows.sort(key=lambda w: -w["years_back"])
        return samples, windows

    def baseline(self, station_id, variable, iso, rules=RULES):
        per_year = rules["min_samples_per_year"]

        def try_window(w):
            samples, windows = self.collect(station_id, variable, iso, w, rules["max_years_back"])
            year_count = sum(1 for x in windows if x["count"] >= per_year)
            reason = None
            if year_count < rules["min_years"]:
                reason = f"표본이 {per_year}개 이상인 서로 다른 과거 연도가 {year_count}개로 기준({rules['min_years']}개 이상)에 못 미칩니다."
            elif len(samples) < rules["min_samples"]:
                reason = f"유효 표본이 {len(samples)}개로 기준({rules['min_samples']}개 이상)에 못 미칩니다."
            period = (f"±{w}일: " + " / ".join(f"{x['from']}~{x['to']}({x['count']})" for x in windows)) if windows else f"±{w}일: 해당 자료 없음"
            return {"sufficient": reason is None, "reason": reason, "window_days": w,
                    "values": [s[1] for s in samples], "dates": [s[0] for s in samples],
                    "sample_count": len(samples), "year_count": year_count, "period": period, "used_fallback": False}

        primary = try_window(rules["window_days"])
        fb = rules.get("fallback_window_days")
        if primary["sufficient"] or not fb or fb <= rules["window_days"]:
            return primary
        fallback = try_window(fb)
        if fallback["sufficient"]:
            fallback["used_fallback"] = True
            return fallback
        primary["reason"] = f"{primary['reason']} (보조 기준 ±{fb}일로도 부족)"
        return primary

    def detect(self, station_id, variable, iso, value=None, rules=RULES):
        """
        value 를 주면 그 값을 판정합니다(예: 오늘 예보 자외선지수). 주지 않으면 그날 관측값을 판정합니다.
        정상 기준은 어느 경우든 같은 관측소의 과거 연도 자료만 씁니다.
        """
        meta = VARIABLES[variable]
        row = self.rows.get((station_id, variable, iso))
        if value is None:
            observed = row["observed_value"] if row and row["quality_flag"] == "ok" else None
            quality = row["quality_flag"] if row else "missing"
        else:
            observed = float(value)
            quality = "ok"
        b = self.baseline(station_id, variable, iso, rules)
        out = {
            "date": iso, "station_id": station_id, "station_name": self.station_name(station_id),
            "uv_variable": variable, "label": meta["label"], "unit": meta["unit"],
            "observed_value": observed, "quality_flag": quality,
            "historical_mean": None, "historical_std": None, "historical_q1": None, "historical_q3": None,
            "z_score": None, "iqr_lower_bound": None, "iqr_upper_bound": None,
            "z_score_result": "undetermined", "iqr_result": "undetermined", "final_result": "undetermined",
            "sample_count": b["sample_count"], "historical_year_count": b["year_count"],
            "baseline_window_days": b["window_days"], "baseline_period": b["period"],
            "used_fallback": b["used_fallback"], "undetermined_reason": "", "reasons": [],
        }
        if observed is None:
            out["undetermined_reason"] = (SUSPECT_REASON if row and row["quality_flag"] == "suspect" else
                                          f"이 날 관측값이 계산에 쓸 수 없는 상태입니다({row['quality_flag']})." if row
                                          else "이 날 관측값이 없습니다.")
            out["reasons"].append(out["undetermined_reason"])
        elif not b["sufficient"]:
            out["undetermined_reason"] = b["reason"]
            out["reasons"].append(b["reason"])
        else:
            z = z_score_test(observed, b["values"], rules["z_threshold"])
            q = iqr_test(observed, b["values"], rules["iqr_k"])
            out.update({
                "historical_mean": z["mean"], "historical_std": z["std"], "historical_q1": q["q1"], "historical_q3": q["q3"],
                "z_score": z["z"], "iqr_lower_bound": q["lower"], "iqr_upper_bound": q["upper"],
                "z_score_result": z["result"], "iqr_result": q["result"], "final_result": combine(z["result"], q["result"]),
                "percentile": round(100.0 * sum(1 for v in b["values"] if v <= observed) / len(b["values"]), 1),
                "p10": quantile(b["values"], 0.10), "p50": quantile(b["values"], 0.50), "p90": quantile(b["values"], 0.90),
            })
            if out["final_result"] == "undetermined":
                out["undetermined_reason"] = z["reason"] or q["reason"] or ""
            out["reasons"] = _explain(out, meta)
        out["final_label"] = FINAL_LABELS[out["final_result"]]
        return out


def _fmt(v, d):
    return "–" if v is None or not math.isfinite(v) else f"{v:.{d}f}"


def _explain(r, meta):
    d, u = meta["digits"], meta["unit"]
    lines = [
        f"기준: 같은 관측소의 과거 {r['historical_year_count']}개 연도, 같은 날짜 ±{r['baseline_window_days']}일 관측값 {r['sample_count']}개"
        + (" (±15일 표본이 부족해 보조 기준 ±30일 사용)" if r["used_fallback"] else "") + ".",
        f"값 {_fmt(r['observed_value'], d)} {u}, 과거 평균 {_fmt(r['historical_mean'], d)} {u}, 표본 표준편차 {_fmt(r['historical_std'], d)}.",
    ]
    if r["z_score"] is not None:
        lines.append(f"Z-score {_fmt(r['z_score'], 2)} → {METHOD_LABELS[r['z_score_result']]} (기준 |Z| ≥ {RULES['z_threshold']:g}).")
    else:
        lines.append("Z-score: 표준편차가 0이어서 계산하지 않았습니다.")
    lines.append(f"IQR 정상 범위 {_fmt(r['iqr_lower_bound'], d)} ~ {_fmt(r['iqr_upper_bound'], d)} {u} "
                 f"(Q1 {_fmt(r['historical_q1'], d)}, Q3 {_fmt(r['historical_q3'], d)}) → {METHOD_LABELS[r['iqr_result']]}.")
    if r["final_result"] == "discordant":
        lines.append('두 방법의 결과가 달라 "방법 간 불일치"로 표시했습니다. 한 방법만 이례적이라고 본 경우입니다.')
    if r["final_result"] in ("high", "discordant") and r["uv_variable"] == "UVI" and r["observed_value"] is not None \
            and r["observed_value"] < 5.5 and (r["z_score"] or 0) > 0:
        lines.append(LOW_GRADE_NOTE)
    if r["final_result"] in ("high", "low", "discordant"):
        lines.append(CAUTION)
    return lines


# ---------------------------------------------------------------- 시·도 ↔ 관측소
# 시·도에 자외선 관측소가 있으면 그 관측소, 없으면 가장 가까운 관측소를 쓰고 화면에 그 사실을 표시합니다.
REGION_STATION = {
    "1100000000": ("108", None),  # 서울
    "2600000000": ("159", None),  # 부산
    "2700000000": ("143", None),  # 대구
    "2800000000": ("112", None),  # 인천
    "2900000000": ("156", None),  # 광주
    "3000000000": ("133", None),  # 대전
    "3100000000": ("152", None),  # 울산
    "3611000000": ("133", "세종에는 자외선 관측소가 없어 가장 가까운 대전 관측소 기준"),
    "4100000000": ("108", "경기에는 자외선 관측소가 없어 가장 가까운 서울 관측소 기준"),
    "5100000000": ("105", "강원 관측소는 강릉(2026-09 북강릉으로 이전)이며 동해안 기후 기준"),
    "4300000000": ("131", None),  # 충북 청주
    "4400000000": ("132", None),  # 충남 안면도
    "5200000000": ("146", None),  # 전북 전주
    "4600000000": ("165", None),  # 전남 목포
    "4700000000": ("138", None),  # 경북 포항
    "4800000000": ("159", "경남에는 자외선 관측소가 없어 가장 가까운 부산 관측소 기준"),
    "5000000000": ("13", None),  # 제주 고산
}


def nearest_station(stations, lat, lon, usable):
    best = None
    for sid, s in stations.items():
        if sid not in usable or "lat" not in s:
            continue
        d = (s["lat"] - lat) ** 2 + ((s["lon"] - lon) * math.cos(math.radians(lat))) ** 2
        if best is None or d < best[0]:
            best = (d, sid)
    if not best:
        return None, None
    km = math.sqrt(best[0]) * 111.0
    return best[1], round(km, 1)


def today_minus(days):
    return (_date.today() - timedelta(days=days)).isoformat()
