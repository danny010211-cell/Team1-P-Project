"""
UV Health Guide - 가설 1~4 검증 스크립트

입력 1) 자외선 일자료 CSV  (anomaly.py와 같은 파일 + 열 2개)
  sido, date, uvi_max, lat         필수
  alt        대표 지점 고도(m)      H1 다중회귀, H3
  snow       일 최심적설(cm)       H3  (ASOS)
  cloud      일평균 전운량(0~10)    H1 다중회귀 (있으면)

입력 2) 진료 CSV  (H4)
  sido, year, code(L55/L57), patients(진료인원), population(주민등록 인구)
  derm_per100k  인구 10만 명당 피부과 수 (있으면 편상관에 사용)

실행
  python hypotheses.py uv.csv health.csv
  python hypotheses.py --demo                 # 가짜 데이터로 동작 확인
결과는 화면 출력 + out/hypothesis_results.txt
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats

from anomaly import baseline_z, season  # 같은 폴더의 anomaly.py 재사용

ALPHA = 0.05
HIGH = 6            # '높음' 이상 (기상청 단계)
MODERATE_MAX = 5    # '보통' 이하 = 0~5
SNOW_FACTORS = {"하한(+30%)": 1.3, "중간(+50%)": 1.5, "WHO 최대(+80%)": 1.8}
ALT_PER_1000M = 0.10  # WHO: 고도 1,000m마다 약 10% 증가

log_lines = []


def log(s=""):
    print(s)
    log_lines.append(str(s))


def verdict(p, direction_ok):
    if p < ALPHA and direction_ok:
        return "지지됨 (유의수준 5%)"
    if p < ALPHA and not direction_ok:
        return "기각 (유의하지만 반대 방향)"
    return "지지되지 않음 (유의하지 않음)"


# ------------------------------------------------------------------ H1
def h1(uv):
    log("=" * 70)
    log("H1. 남쪽일수록 연평균 일최대 UVI가 높다")
    log("=" * 70)
    # 연도별 평균 → 연도 평균 (연도마다 결측일 수가 달라도 공평하게)
    yearly = uv.groupby(["sido", "year"])["uvi"].mean()
    site = yearly.groupby("sido").mean().rename("uvi").to_frame()
    site["lat"] = uv.groupby("sido")["lat"].first()
    for c in ["alt", "cloud"]:
        if c in uv:
            site[c] = uv.groupby("sido")[c].mean()
    site = site.reset_index()

    r, p_r = stats.pearsonr(site["lat"], site["uvi"])
    rho, p_rho = stats.spearmanr(site["lat"], site["uvi"])
    lr = stats.linregress(site["lat"], site["uvi"])
    t_crit = stats.t.ppf(0.975, len(site) - 2)
    p_one = lr.pvalue / 2 if lr.slope < 0 else 1 - lr.pvalue / 2  # 단측: 기울기 < 0

    log(f"시도 수 n = {len(site)}")
    log(site.sort_values("lat")[["sido", "lat", "uvi"] + [c for c in ["alt", "cloud"] if c in site]]
        .round(2).to_string(index=False))
    log(f"\nPearson r = {r:.3f} (p = {p_r:.4f}),  Spearman ρ = {rho:.3f} (p = {p_rho:.4f})")
    log(f"단순회귀: UVI = {lr.intercept:.2f} + ({lr.slope:.3f}) × 위도   "
        f"기울기 95% CI [{lr.slope - t_crit*lr.stderr:.3f}, {lr.slope + t_crit*lr.stderr:.3f}],  R² = {lr.rvalue**2:.3f}")
    log(f"→ 위도 1도 남쪽으로 갈 때 연평균 UVI {-lr.slope:+.2f}")
    log(f"단측 검정(기울기<0) p = {p_one:.4f} → {verdict(p_one, lr.slope < 0)}")

    # 다중회귀 (고도·운량 통제)
    covs = [c for c in ["alt", "cloud"] if c in site and site[c].notna().all()]
    if covs:
        X = np.column_stack([np.ones(len(site)), site["lat"]] + [site[c] for c in covs])
        y = site["uvi"].values
        beta, *_ = np.linalg.lstsq(X, y, rcond=None)
        resid = y - X @ beta
        dof = len(y) - X.shape[1]
        se = np.sqrt(np.diag(np.sum(resid**2) / dof * np.linalg.inv(X.T @ X)))
        names = ["절편", "위도"] + covs
        log(f"\n다중회귀 (통제: {', '.join(covs)}), 자유도 {dof}")
        for n, b, s in zip(names, beta, se):
            t = b / s
            log(f"  {n:<6} β = {b:8.4f}  SE = {s:.4f}  t = {t:6.2f}  p = {2*stats.t.sf(abs(t), dof):.4f}")
        log("  ※ n=17에 변수 3개면 추정이 불안정함 → 참고용으로만 해석")
    return site


# ------------------------------------------------------------------ H2
def h2(uv):
    log("\n" + "=" * 70)
    log("H2. '보통' 이하인데 z≥1.5인 날은 봄철에 더 자주 나온다")
    log("=" * 70)
    uv = uv.copy()
    uv["z"] = baseline_z(uv, n_years=None)
    ev = uv.dropna(subset=["z"]).copy()
    ev["조건부이상"] = (ev["uvi"] <= MODERATE_MAX) & (ev["z"] >= 1.5)
    ev["무조건이상"] = ev["z"] >= 1.5

    def table(col):
        t = pd.crosstab(ev["season"], ev[col]).reindex(["봄", "여름", "가을", "겨울"])
        t.columns = ["해당없음", "이상일"]
        t["비율(%)"] = (100 * t["이상일"] / t.sum(axis=1)).round(2)
        return t

    for col, title in [("조건부이상", "가설 정의 (보통 이하 & z≥1.5)"),
                       ("무조건이상", "비교용 (등급 조건 없이 z≥1.5)")]:
        t = table(col)
        chi2, p, dof, exp = stats.chi2_contingency(t[["해당없음", "이상일"]])
        log(f"\n[{title}]  평가일수 {len(ev):,}")
        log(t.to_string())
        small = (exp < 5).sum()
        log(f"χ² = {chi2:.2f}, 자유도 {dof}, p = {p:.4g}  (기대빈도<5 칸: {small}개)")
        # 봄 vs 나머지 2×2 + 표준화잔차
        obs = t[["해당없음", "이상일"]].values
        std_res = (obs - exp) / np.sqrt(exp)
        log("표준화잔차(이상일 열, |값|>2면 그 계절이 특히 많거나 적음): " +
            ", ".join(f"{s} {v:+.2f}" for s, v in zip(t.index, std_res[:, 1])))
        spring = t.loc["봄", ["해당없음", "이상일"]].values
        rest = t.drop("봄")[["해당없음", "이상일"]].sum().values
        odds, p_f = stats.fisher_exact([spring[::-1], rest[::-1]], alternative="greater")
        top = t["비율(%)"].idxmax()
        log(f"봄 vs 나머지: 오즈비 {odds:.2f}, Fisher 단측 p = {p_f:.4g},  비율이 가장 높은 계절: {top}")
        if col == "조건부이상":
            log(f"→ {verdict(p_f, top == '봄')}")
    log("\n※ 같은 날 여러 시도가 함께 이상일이 되는 경우가 많아(공간 상관) 실제 p값은 이보다 클 수 있음.")
    log("  보강: 날짜 단위로 '전국 중 1곳 이상 이상일'로 묶어 다시 검정해 보기.")
    return ev


# ------------------------------------------------------------------ H3
def h3(uv, target_sidos=("강원",)):
    log("\n" + "=" * 70)
    log("H3. 겨울 강원 산간: WHO 보정 시 '높음(6+)' 이상 날이 크게 는다  [시나리오 분석]")
    log("=" * 70)
    if "snow" not in uv or "alt" not in uv:
        log("snow(적설), alt(고도) 열이 없어 건너뜀")
        return
    w = uv[uv["sido"].isin(target_sidos) & uv["date"].dt.month.isin([12, 1, 2])].copy()
    w["적설일"] = w["snow"].fillna(0) > 0
    alt_f = 1 + ALT_PER_1000M * w["alt"] / 1000
    rows = [{"시나리오": "보정 전", "높음 이상 일수": int((w["uvi"] >= HIGH).sum())}]
    for name, f in SNOW_FACTORS.items():
        adj = w["uvi"] * np.where(w["적설일"], f, 1.0) * alt_f
        rows.append({"시나리오": f"적설 {name} + 고도", "높음 이상 일수": int((adj >= HIGH).sum())})
    res = pd.DataFrame(rows)
    res["겨울 일수 대비(%)"] = (100 * res["높음 이상 일수"] / len(w)).round(1)
    log(f"대상: {', '.join(target_sidos)}, 겨울 {len(w)}일 (적설일 {int(w['적설일'].sum())}일), 고도 {w['alt'].iloc[0]:.0f} m")
    log(res.to_string(index=False))
    need = (HIGH / (1.8 * alt_f.iloc[0]))
    log(f"\n해석 도우미: WHO 최대 보정에서 '높음'이 되려면 원래 지수가 약 {need:.1f} 이상이어야 함.")
    log(f"이 기간 원래 지수 분포: {w['uvi'].value_counts().sort_index().to_dict()}")
    log("※ 배율을 곱하면 늘어나는 건 정의상 당연 → '얼마나·어떤 조건에서' 기준선을 넘는지를 보여주는 민감도 분석으로 보고")


# ------------------------------------------------------------------ H4
def h4(site, health):
    log("\n" + "=" * 70)
    log("H4. 연평균 UVI가 높은 시도일수록 인구 10만 명당 L55·L57 진료인원이 많다")
    log("=" * 70)
    h = health.copy()
    h["rate"] = h["patients"] / h["population"] * 1e5
    per = h.groupby(["sido", "code"])["rate"].mean().unstack()
    per["L55+L57"] = per.sum(axis=1)
    df = site[["sido", "uvi"]].merge(per.reset_index(), on="sido")
    if "derm_per100k" in health:
        df = df.merge(health.groupby("sido")["derm_per100k"].mean().reset_index(), on="sido")
    log(f"시도 수 n = {len(df)}")
    log(df.round(2).sort_values("uvi", ascending=False).to_string(index=False))

    rng = np.random.default_rng(42)
    for col in [c for c in ["L55", "L57", "L55+L57"] if c in df]:
        rho, p = stats.spearmanr(df["uvi"], df[col])
        boots = []
        for _ in range(2000):
            i = rng.integers(0, len(df), len(df))
            if df["uvi"].iloc[i].nunique() > 1:
                boots.append(stats.spearmanr(df["uvi"].iloc[i], df[col].iloc[i])[0])
        lo, hi = np.nanpercentile(boots, [2.5, 97.5])
        p_one = p / 2 if rho > 0 else 1 - p / 2
        log(f"\n{col}: Spearman ρ = {rho:.3f}, 부트스트랩 95% CI [{lo:.2f}, {hi:.2f}], 단측 p = {p_one:.4f}"
            f" → {verdict(p_one, rho > 0)}")
        if "derm_per100k" in df:
            # 순위 편상관: 피부과 접근성 통제
            R = df[["uvi", col, "derm_per100k"]].rank()
            rxy, rxz, ryz = R.corr().loc["uvi", col], R.corr().loc["uvi", "derm_per100k"], R.corr().loc[col, "derm_per100k"]
            pr = (rxy - rxz * ryz) / np.sqrt((1 - rxz**2) * (1 - ryz**2))
            t = pr * np.sqrt((len(df) - 3) / (1 - pr**2))
            log(f"   피부과 수 통제 편상관 = {pr:.3f} (p = {2*stats.t.sf(abs(t), len(df)-3):.4f})")
    log("\n※ 시도 평균끼리의 상관이라 개인 수준 인과로 해석 불가(생태학적 오류). 연령구조·의료 접근성 차이도 섞여 있음.")


# ------------------------------------------------------------------ 가짜 데이터
def demo():
    rng = np.random.default_rng(1)
    sidos = {"서울": (37.57, 86), "부산": (35.10, 70), "대구": (35.88, 64), "인천": (37.48, 69),
             "광주": (35.17, 73), "대전": (36.37, 69), "울산": (35.56, 35), "세종": (36.48, 50),
             "경기": (37.27, 34), "강원": (37.68, 772), "충북": (36.64, 57), "충남": (36.49, 28),
             "전북": (35.82, 61), "전남": (34.82, 46), "경북": (36.03, 3), "경남": (35.16, 30),
             "제주": (33.51, 20)}
    from anomaly import clear_sky_uvi
    dates = pd.date_range("2021-01-01", "2025-12-31")
    rows = []
    for s, (lat, alt) in sidos.items():
        cloud = np.clip(rng.normal(5.5 if s == "제주" else 5, 3, len(dates)), 0, 10)
        uvi = clear_sky_uvi(lat, dates.dayofyear.values) * (1 - 0.06 * cloud) * (1 + 0.1 * alt / 1000)
        uvi = np.round(uvi + rng.normal(0, 0.6, len(dates))).clip(0)
        snow = np.where((dates.month.isin([12, 1, 2])) & (rng.random(len(dates)) < (0.5 if s == "강원" else 0.05)),
                        rng.integers(1, 30, len(dates)), 0)
        rows.append(pd.DataFrame({"sido": s, "date": dates, "uvi_max": uvi, "lat": lat, "alt": alt,
                                  "cloud": cloud.round(1), "snow": snow}))
    uv = pd.concat(rows, ignore_index=True)
    hrows = []
    for s, (lat, alt) in sidos.items():
        pop = rng.integers(300_000, 13_000_000)
        for y in range(2020, 2025):
            for code, base in [("L55", 20), ("L57", 60)]:
                rate = base * (1 + 0.08 * (38 - lat)) * rng.normal(1, 0.25)
                hrows.append({"sido": s, "year": y, "code": code, "patients": int(rate * pop / 1e5),
                              "population": pop, "derm_per100k": round(rng.normal(3, 1), 2)})
    return uv, pd.DataFrame(hrows)


def main():
    if "--demo" in sys.argv:
        uv, health = demo()
        log("※ 가짜 데이터로 실행한 결과입니다 (동작 확인용, 결론 아님)\n")
    elif len(sys.argv) >= 2:
        uv = pd.read_csv(sys.argv[1])
        health = pd.read_csv(sys.argv[2]) if len(sys.argv) >= 3 else None
    else:
        sys.exit(__doc__)
    uv = uv.rename(columns={"uvi_max": "uvi"})
    uv["date"] = pd.to_datetime(uv["date"])
    uv = uv.sort_values(["sido", "date"]).reset_index(drop=True)
    uv["year"], uv["doy"] = uv["date"].dt.year, uv["date"].dt.dayofyear
    uv["season"] = uv["date"].dt.month.map(season)

    site = h1(uv)
    h2(uv)
    h3(uv)
    if health is not None:
        h4(site, health)
    Path("out").mkdir(exist_ok=True)
    Path("out/hypothesis_results.txt").write_text("\n".join(log_lines), encoding="utf-8")


if __name__ == "__main__":
    main()
