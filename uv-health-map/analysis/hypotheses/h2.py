"""H2: 절대 등급 '보통' 이하(반올림 지수 ≤5)이면서 평년 대비 z ≥ 1.5인 날은 봄에 더 자주 나온다."""
import json
from common import *
from scipy import stats
import statsmodels.api as sm
import statsmodels.formula.api as smf
from statsmodels.stats.contingency_tables import Table

W = 15

def baseline_z(d, min_n=60, robust=False, drop_bad=False):
    """같은 관측소·다른 연도·같은 날짜 ±15일 분포로 z 계산 (소논문 정의)."""
    d = d[d.uvi_max.notna()].copy()
    if drop_bad:
        d = d[d.uvi_max <= 15]          # 물리적으로 불가능한 값(목포 2026 최대 120) 제외
    d["doy"] = d.date.dt.dayofyear
    out = []
    for stn, g in d.groupby("station_id"):
        years = sorted(g.year.unique())
        Y = np.full((len(years), 367), np.nan)
        yi = {y: i for i, y in enumerate(years)}
        Y[[yi[y] for y in g.year], g.doy.values] = g.uvi_max.values
        Y = Y[:, 1:]                     # 1..366 → 0..365
        if robust:
            med = np.full(Y.shape, np.nan); mad = np.full(Y.shape, np.nan); cnt = np.zeros(Y.shape)
            for j in range(366):
                cols = [(j + k) % 366 for k in range(-W, W + 1)]
                block = Y[:, cols]
                for i in range(len(years)):
                    b = np.delete(block, i, axis=0).ravel(); b = b[~np.isnan(b)]
                    cnt[i, j] = len(b)
                    if len(b):
                        m = np.median(b); med[i, j] = m; mad[i, j] = 1.4826 * np.median(np.abs(b - m))
            mu, sd = med, mad
        else:
            V = ~np.isnan(Y); Y0 = np.where(V, Y, 0.0)
            S = np.zeros(Y.shape); Q = np.zeros(Y.shape); N = np.zeros(Y.shape)
            for k in range(-W, W + 1):
                S += np.roll(Y0, -k, axis=1); Q += np.roll(Y0 ** 2, -k, axis=1); N += np.roll(V, -k, axis=1)
            St, Qt, Nt = S.sum(0), Q.sum(0), N.sum(0)
            cnt = Nt - N; s = St - S; q = Qt - Q
            mu = s / np.where(cnt > 0, cnt, np.nan)
            sd = np.sqrt((q - cnt * mu ** 2) / np.where(cnt > 1, cnt - 1, np.nan))
        for y, doy, v in zip(g.year, g.doy, g.uvi_max):
            i, j = yi[y], doy - 1
            out.append((stn, y, doy, v, mu[i, j], sd[i, j], cnt[i, j]))
    b = pd.DataFrame(out, columns=["station_id", "year", "doy", "uvi_max", "mu", "sd", "n_base"])
    d = d.merge(b, on=["station_id", "year", "doy", "uvi_max"], how="left")
    d = d[(d.n_base >= min_n) & (d.sd > 0)].copy()
    d["z"] = (d.uvi_max - d.mu) / d.sd
    d["grade_low"] = kma_round(d.uvi_max) <= 5
    return d

SEASONS = ["봄", "여름", "가을", "겨울"]

def crosstab(d, flag):
    t = pd.crosstab(d.season, flag).reindex(SEASONS).fillna(0).astype(int)
    t.columns = ["아님", "이상일"] if list(t.columns) == [False, True] else t.columns
    return t

def chi_block(t):
    chi2, p, dof, exp = stats.chi2_contingency(t.values, correction=False)
    n = t.values.sum(); v = np.sqrt(chi2 / (n * (min(t.shape) - 1)))
    adj = Table(t.values).resid_pearson  # 피어슨 잔차
    # 조정된 표준화 잔차(Haberman)
    r = t.values.sum(1, keepdims=True) / n; c = t.values.sum(0, keepdims=True) / n
    asr = (t.values - exp) / np.sqrt(exp * (1 - r) * (1 - c))
    return {"chi2": chi2, "df": dof, "p": p, "cramers_v": v, "min_expected": float(exp.min()),
            "adj_resid_anomaly_col": dict(zip(t.index, asr[:, -1].round(2)))}

def or_ci(a, b, c, d_):
    """2x2 오즈비와 95% CI (0 칸이면 0.5 보정)."""
    if 0 in (a, b, c, d_):
        a, b, c, d_ = a + .5, b + .5, c + .5, d_ + .5
    o = (a * d_) / (b * c); se = np.sqrt(1 / a + 1 / b + 1 / c + 1 / d_)
    return o, float(np.exp(np.log(o) - 1.96 * se)), float(np.exp(np.log(o) + 1.96 * se))

def posthoc(d, flag):
    res = {}
    pairs = [(a, b) for i, a in enumerate(SEASONS) for b in SEASONS[i + 1:]]
    for a, b in pairs:
        x = d[d.season.isin([a, b])]
        f = flag[x.index]
        t = pd.crosstab(x.season == a, f).reindex(index=[True, False], columns=[True, False]).fillna(0).astype(int)
        _, p = stats.fisher_exact(t.values)
        o = or_ci(t.values[0, 0], t.values[0, 1], t.values[1, 0], t.values[1, 1])
        res[f"{a} vs {b}"] = {"OR": o[0], "ci": o[1:], "p": p, "p_bonf": min(1, p * len(pairs))}
    # 봄 vs 나머지 (가설의 핵심, 단측)
    t = pd.crosstab(d.season == "봄", flag).reindex(index=[True, False], columns=[True, False]).fillna(0).astype(int)
    o = or_ci(t.values[0, 0], t.values[0, 1], t.values[1, 0], t.values[1, 1])
    _, p_greater = stats.fisher_exact(t.values, alternative="greater")
    _, p_less = stats.fisher_exact(t.values, alternative="less")
    res["봄 vs 나머지"] = {"OR": o[0], "ci": o[1:], "p_one_sided_spring_more": p_greater, "p_one_sided_spring_less": p_less}
    return res

def cluster_logit(d, flag):
    """관측소 묶음 강건 표준오차 로지스틱 회귀(같은 관측소 날짜끼리 독립 아님 보정). 기준 = 봄."""
    x = d.assign(y=flag.astype(int), season=pd.Categorical(d.season, categories=SEASONS))
    x = x[x.season != "여름"] if x.loc[x.season == "여름", "y"].sum() == 0 else x  # 여름 0건이면 완전분리 → 제외
    x["season"] = x["season"].cat.remove_unused_categories()
    m = smf.glm("y ~ C(season, Treatment('봄'))", data=x, family=sm.families.Binomial()).fit(
        cov_type="cluster", cov_kwds={"groups": pd.factorize(x.station_id)[0]})
    ci = m.conf_int()
    return {k.replace("C(season, Treatment('봄'))", ""): {"OR": float(np.exp(m.params[k])),
            "ci": [float(np.exp(ci.loc[k, 0])), float(np.exp(ci.loc[k, 1]))], "p": float(m.pvalues[k])}
            for k in m.params.index if k != "Intercept"} | {"note": "여름은 이상일 0건(완전분리)이라 모형에서 제외" if "여름" not in x.season.cat.categories else ""}

def station_consistency(d, flag):
    rows = []
    for stn, g in d.groupby("station_id"):
        f = flag[g.index]
        r = g.assign(f=f).groupby("season").f.mean().reindex(SEASONS) * 100
        rows.append({"station": NAME[stn], **r.round(2).to_dict(), "top": r.idxmax()})
    return rows

def year_consistency(d, flag):
    x = d.assign(f=flag, sy=np.where(d.month == 12, d.year + 1, d.year))   # 12월은 다음 해 겨울로
    r = x.groupby(["sy", "season"]).f.mean().unstack().reindex(columns=SEASONS) * 100
    return r.round(2)

def run():
    d0 = load_uvi()
    d = baseline_z(d0, drop_bad=True)   # 기본: 물리적으로 불가능한 값(>15) 제외 — 소논문 수치와 일치
    flag = (d.grade_low & (d.z >= 1.5))
    out = {"n_judged": int(len(d)), "years": [int(d.year.min()), int(d.year.max())]}
    t = crosstab(d, flag); out["table_all_days"] = t.assign(low=d.groupby("season").grade_low.sum().reindex(SEASONS).values).to_dict("index")
    out["rate_all"] = (t["이상일"] / t.sum(1) * 100).round(2).to_dict()
    out["rate_among_low"] = (t["이상일"] / d.groupby("season").grade_low.sum().reindex(SEASONS) * 100).round(2).to_dict()
    out["chi_all"] = chi_block(t)
    # 조건부: '보통' 이하인 날만 분모
    low = d[d.grade_low]
    t2 = crosstab(low, flag[low.index]); out["chi_among_low"] = chi_block(t2)
    out["posthoc_all"] = posthoc(d, flag)
    out["posthoc_among_low"] = posthoc(low, flag[low.index])
    out["cluster_logit_all"] = cluster_logit(d, flag)
    out["cluster_logit_among_low"] = cluster_logit(low, flag[low.index])
    out["by_station"] = station_consistency(d, flag)
    yc = year_consistency(d, flag); out["by_season_year"] = {int(k): v for k, v in yc.to_dict("index").items()}
    out["years_winter_top"] = int((yc.idxmax(axis=1) == "겨울").sum()); out["years_total"] = int(len(yc.dropna(how="all")))
    # 민감도
    sens = {}
    for z in (1.0, 1.5, 2.0, 2.5):
        f = d.grade_low & (d.z >= z); tt = crosstab(d, f)
        sens[f"z>={z}"] = {"rate": (tt["이상일"] / tt.sum(1) * 100).round(2).to_dict(), "chi_p": chi_block(tt)["p"]}
    f = d.grade_low & (d.uvi_max - d.mu >= 1.0); tt = crosstab(d, f)
    sens["평년보다 지수 1 이상 높음"] = {"rate": (tt["이상일"] / tt.sum(1) * 100).round(2).to_dict(), "chi_p": chi_block(tt)["p"]}
    f = (d.z >= 1.5); tt = crosstab(d, f)
    sens["등급 조건 없이 z>=1.5"] = {"rate": (tt["이상일"] / tt.sum(1) * 100).round(2).to_dict(), "chi_p": chi_block(tt)["p"]}
    db = baseline_z(d0, drop_bad=False); fb = db.grade_low & (db.z >= 1.5); tt = crosstab(db, fb)
    sens["이상값(>15) 포함"] = {"rate": (tt["이상일"] / tt.sum(1) * 100).round(2).to_dict(), "chi_p": chi_block(tt)["p"], "n": int(len(db))}
    dr = baseline_z(d0, robust=True, drop_bad=True); fr = dr.grade_low & (dr.z >= 1.5); tt = crosstab(dr, fr)
    sens["강건 z(중앙값·MAD)"] = {"rate": (tt["이상일"] / tt.sum(1) * 100).round(2).to_dict(), "chi_p": chi_block(tt)["p"]}
    c = d[(d.year >= 2019) & (d.year <= 2025)]; fc = c.grade_low & (c.z >= 1.5); tt = crosstab(c, fc)
    sens["2019~2025만"] = {"rate": (tt["이상일"] / tt.sum(1) * 100).round(2).to_dict(), "chi_p": chi_block(tt)["p"], "n": int(len(c))}
    # 봄을 월별로 쪼개 보기
    out["monthly_rate"] = (d.assign(f=flag).groupby("month").f.mean() * 100).round(2).to_dict()
    # 계절별 평년 표준편차(겨울은 분포가 좁아 z가 쉽게 커지는지)
    out["season_sd"] = d.groupby("season").sd.median().reindex(SEASONS).round(3).to_dict()
    out["season_mu"] = d.groupby("season").mu.median().reindex(SEASONS).round(3).to_dict()
    out["sensitivity"] = sens
    return out

if __name__ == "__main__":
    o = run()
    json.dump(o, open(os.path.join(HERE, "h2_results.json"), "w"), ensure_ascii=False, indent=1, default=lambda x: x.item() if hasattr(x, "item") else str(x))
    for k in ["n_judged", "years", "table_all_days", "rate_all", "rate_among_low", "chi_all", "chi_among_low",
              "posthoc_all", "cluster_logit_all", "cluster_logit_among_low", "years_winter_top", "years_total",
              "monthly_rate", "season_sd", "season_mu", "sensitivity"]:
        print(k, json.dumps(o[k], ensure_ascii=False, default=lambda x: x.item() if hasattr(x, "item") else str(x)))
    for r in o["by_station"]: print(r)
