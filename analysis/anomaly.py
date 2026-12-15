"""
UV Health Guide - 이상탐지 (기본형 + 비교형 + 민감도 분석)

입력 CSV 1개 (시도·날짜 단위로 이미 합쳐 둔 것)
  sido      : 시도명 (예: 서울)
  date      : 날짜 (YYYY-MM-DD)
  uvi_max   : 06시 발표 '오늘' 예보의 일최대 자외선지수
  lat       : 대표 지점 위도
  cloud     : ASOS 일 평균 전운량 (0~10)          ← 비교형에만 필요
  (열 이름이 다르면 아래 COLS만 바꾸면 됨)

실행
  python anomaly.py data.csv            # 실제 데이터
  python anomaly.py --demo              # 가짜 데이터로 동작 확인

출력 (out/ 폴더)
  normals.csv        웹사이트용 평년값 표 (시도 × 연중일): 중앙값, 척도, 상위 90%
  anomalies.csv      날짜별 z, 판정(평년 대비), 날씨 대비 z, 판정, 계절
  sensitivity.csv    임계값 × 평년기간 조합별 이상일 수, 기준 조합과의 겹침(Jaccard)
  z_agreement.csv    평년기간끼리 z 순위가 얼마나 같은지(Spearman)
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

COLS = {"sido": "sido", "date": "date", "uvi": "uvi_max", "lat": "lat", "cloud": "cloud"}

WINDOW = 15          # 평년 계산 시 앞뒤 ±15일을 같은 시기로 묶음
MIN_SCALE = 0.5      # 겨울엔 값이 거의 같아 MAD=0 → z 폭주 방지용 최소 척도
MIN_N = 20           # 평년 계산에 필요한 최소 표본 수
CAUTION, ANOMALY = 1.5, 2.0


# ---------------------------------------------------------------- 공통
def season(month):
    return {12: "겨울", 1: "겨울", 2: "겨울", 3: "봄", 4: "봄", 5: "봄",
            6: "여름", 7: "여름", 8: "여름"}.get(month, "가을")


def label(z):
    if pd.isna(z):
        return "판정불가"
    if z >= ANOMALY:
        return "이례적 높음"
    if z >= CAUTION:
        return "주의(높음)"
    if z <= -ANOMALY:
        return "이례적 낮음"
    if z <= -CAUTION:
        return "주의(낮음)"
    return "평년 수준"


def circ_dist(a, b):
    """연중일 사이 거리 (12/31과 1/1은 1일 차이)"""
    d = np.abs(a - b)
    return np.minimum(d, 366 - d)


def robust_stats(values):
    """중앙값, 척도(1.4826*MAD, 최소 MIN_SCALE), 90백분위"""
    if len(values) < MIN_N:
        return np.nan, np.nan, np.nan
    med = np.median(values)
    scale = max(1.4826 * np.median(np.abs(values - med)), MIN_SCALE)
    return med, scale, np.percentile(values, 90)


# ---------------------------------------------------------------- 1. 기본형: 평년 대비 robust z
def baseline_z(df, n_years=None):
    """
    각 날짜를 '그 해 이전 n_years년'의 같은 시기(±WINDOW일) 값과 비교.
    자기 자신과 같은 해는 평년에 넣지 않음(누수 방지).
    n_years=None 이면 그 이전 전체 연도 사용.
    """
    out = np.full(len(df), np.nan)
    for sido, g in df.groupby("sido"):
        years, doys, vals = g["year"].values, g["doy"].values, g["uvi"].values
        for i in range(len(g)):
            y = years[i]
            lo = -np.inf if n_years is None else y - n_years
            m = (years < y) & (years >= lo) & (circ_dist(doys, doys[i]) <= WINDOW)
            m &= ~np.isnan(vals)
            med, scale, _ = robust_stats(vals[m])
            out[g.index[i]] = (vals[i] - med) / scale if not np.isnan(med) else np.nan
    return out


def build_normals_table(df, n_years=3):
    """웹사이트에 넣을 평년값: 가장 최근 n_years년 기준, 시도 × 연중일 1~366"""
    last = df["year"].max()
    use = df[df["year"] > last - n_years]
    rows = []
    for sido, g in use.groupby("sido"):
        doys, vals = g["doy"].values, g["uvi"].values
        for d in range(1, 367):
            m = (circ_dist(doys, d) <= WINDOW) & ~np.isnan(vals)
            med, scale, p90 = robust_stats(vals[m])
            rows.append({"sido": sido, "doy": d, "median": med, "scale": scale,
                         "p90": p90, "n": int(m.sum()),
                         "years": f"{last - n_years + 1}-{last}"})
    return pd.DataFrame(rows)


# ---------------------------------------------------------------- 2. 비교형: 날씨 대비
def clear_sky_uvi(lat, doy):
    """정오 맑은 날 UVI 근사 (오존 약 300DU 가정, Madronich 단순식 UVI≈12.5·cosθ^2.42)"""
    decl = 23.44 * np.sin(np.radians(360 / 365 * (doy - 81)))
    cos_sza = np.cos(np.radians(lat - decl)).clip(0, 1)
    return 12.5 * cos_sza ** 2.42


def weather_z(df, train_until_year):
    """
    기대값 = a·맑은날UVI + b·맑은날UVI·(운량/10)   (train_until_year까지로 학습)
    잔차를 robust z로 바꿔 '날씨에 비해 이상한 날' 판정.
    """
    clear = clear_sky_uvi(df["lat"].values, df["doy"].values)
    X = np.column_stack([clear, clear * df["cloud"].values / 10])
    y = df["uvi"].values
    ok = ~np.isnan(X).any(1) & ~np.isnan(y)
    tr = ok & (df["year"].values <= train_until_year)
    coef, *_ = np.linalg.lstsq(X[tr], y[tr], rcond=None)
    expected = X @ coef
    resid = y - expected
    med = np.nanmedian(resid[tr])
    scale = max(1.4826 * np.nanmedian(np.abs(resid[tr] - med)), MIN_SCALE)
    test = ok & ~tr
    mae = np.mean(np.abs(resid[test])) if test.any() else np.nan
    return clear, expected, (resid - med) / scale, coef, mae


# ---------------------------------------------------------------- 3. 민감도
def jaccard(a, b):
    a, b = set(a), set(b)
    return len(a & b) / len(a | b) if a | b else np.nan


def sensitivity(df, period_opts, thresholds, eval_years, ref=("3년", 2.0)):
    """같은 평가기간(eval_years)의 날짜에 대해, 조합별 '이례적 높음' 날짜 집합 비교"""
    ev = df[df["year"].isin(eval_years)]
    sets, rows = {}, []
    for pname in period_opts:
        z = ev[f"z_{pname}"]
        for t in thresholds:
            key = (pname, t)
            sets[key] = list(zip(ev.loc[z >= t, "sido"], ev.loc[z >= t, "date"]))
    for (pname, t), s in sets.items():
        rows.append({"평년기간": pname, "임계값": t, "이상일수": len(s),
                     "비율(%)": round(100 * len(s) / max(len(ev), 1), 2),
                     f"Jaccard_vs_{ref[0]}·{ref[1]}": round(jaccard(s, sets[ref]), 3),
                     "같은임계값_다른기간_Jaccard": round(np.nanmean([
                         jaccard(s, sets[(p2, t)]) for p2 in period_opts if p2 != pname]), 3)})
    return pd.DataFrame(rows)


# ---------------------------------------------------------------- 가짜 데이터 (동작 확인용)
def demo_data():
    rng = np.random.default_rng(0)
    sidos = {"서울": 37.57, "부산": 35.10, "광주": 35.17, "강원": 37.75, "제주": 33.51}
    dates = pd.date_range("2021-01-01", "2025-12-31")
    rows = []
    for s, lat in sidos.items():
        cloud = np.clip(rng.normal(5, 3, len(dates)), 0, 10)
        clear = clear_sky_uvi(lat, dates.dayofyear.values)
        uvi = np.round(clear * (1 - 0.06 * cloud) + rng.normal(0, 0.6, len(dates))).clip(0)
        rows.append(pd.DataFrame({"sido": s, "date": dates, "uvi_max": uvi,
                                  "lat": lat, "cloud": cloud.round(1)}))
    return pd.concat(rows, ignore_index=True)


# ---------------------------------------------------------------- 실행
def main():
    if "--demo" in sys.argv:
        raw = demo_data()
    elif len(sys.argv) > 1:
        raw = pd.read_csv(sys.argv[1])
    else:
        sys.exit(__doc__)

    df = raw.rename(columns={v: k for k, v in COLS.items()})
    df["date"] = pd.to_datetime(df["date"])
    df = df.sort_values(["sido", "date"]).reset_index(drop=True)
    df["year"], df["doy"] = df["date"].dt.year, df["date"].dt.dayofyear
    df["season"] = df["date"].dt.month.map(season)

    out = Path("out"); out.mkdir(exist_ok=True)
    years = sorted(df["year"].unique())
    print(f"데이터: {len(df):,}행, 시도 {df['sido'].nunique()}개, {years[0]}~{years[-1]}")

    # 1) 기본형 - 평년기간 3가지
    periods = {"2년": 2, "3년": 3, "전체": None}
    for name, n in periods.items():
        df[f"z_{name}"] = baseline_z(df, n)
    df["판정_평년대비"] = df["z_3년"].map(label)
    build_normals_table(df, 3).to_csv(out / "normals.csv", index=False, encoding="utf-8-sig")

    # 2) 비교형 - 마지막 해를 시험용으로 남기고 학습
    has_cloud = "cloud" in df and df["cloud"].notna().any()
    if has_cloud:
        clear, exp, wz, coef, mae = weather_z(df, train_until_year=years[-2])
        df["맑은날UVI"], df["기대UVI"], df["z_날씨대비"] = clear.round(2), exp.round(2), wz
        df["판정_날씨대비"] = df["z_날씨대비"].map(label)
        print(f"비교형 계수: 맑은날 {coef[0]:.2f}, 맑은날×운량 {coef[1]:.2f} | 시험연도 MAE {mae:.2f}")

    keep = ["sido", "date", "season", "uvi", "z_3년", "판정_평년대비"] + \
           (["기대UVI", "z_날씨대비", "판정_날씨대비"] if has_cloud else [])
    df[keep].to_csv(out / "anomalies.csv", index=False, encoding="utf-8-sig")

    # 3) 민감도 - 3년 평년이 가능한 연도부터 평가 (2년·3년·전체 모두 같은 날짜로 비교)
    eval_years = [y for y in years if y >= years[0] + 3]
    sens = sensitivity(df, list(periods), [1.5, 2.0, 2.5], eval_years)
    sens.to_csv(out / "sensitivity.csv", index=False, encoding="utf-8-sig")

    ev = df[df["year"].isin(eval_years)]
    zc = ev[[f"z_{p}" for p in periods]].corr(method="spearman").round(3)
    zc.to_csv(out / "z_agreement.csv", encoding="utf-8-sig")

    # 요약 출력
    print(f"\n[민감도] 평가연도 {eval_years}")
    print(sens.to_string(index=False))
    print("\n[z 순위 일치도 Spearman]\n", zc.to_string())
    print("\n[평년 대비 판정 × 계절] (3년 평년)")
    print(pd.crosstab(ev["season"], ev["판정_평년대비"]).to_string())
    if has_cloud:
        print("\n[두 판정 교차표] 행=평년대비, 열=날씨대비")
        print(pd.crosstab(ev["판정_평년대비"], ev["판정_날씨대비"]).to_string())
    print(f"\n저장: {out.resolve()}")


if __name__ == "__main__":
    main()
