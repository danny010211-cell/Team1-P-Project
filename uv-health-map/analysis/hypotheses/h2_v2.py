"""H2(수정): 등급 조건 없이 보면, 평년 대비 이상 높은 날(z ≥ 1.5)의 비율은 계절에 따라 다르지 않다.

기존 H2(등급 '보통' 이하 & z ≥ 1.5)의 계절 차이가 '등급 조건'에서 생긴 것인지 확인한다.
- 주 검정: 계절(4) × 이상 고값일(2) 카이제곱 + 효과크기(Cramér's V)
- 동등성 검정: '계절 차이가 작은 효과(Cohen w = 0.1) 미만'인지 비중심 카이제곱으로 검정(Wellek 방식)
- 같은 관측소 날짜끼리의 상관 보정: 관측소 군집 강건 로지스틱 회귀(전체 계절 Wald 검정)
- 분해: 기존 정의의 계절 차이 중 얼마가 등급 조건에서 오는가
"""
import json
from common import *
from scipy import stats
import statsmodels.api as sm
import statsmodels.formula.api as smf
from h2 import baseline_z, crosstab, chi_block, posthoc, SEASONS


def equivalence_chi(t, w0=0.1):
    """H0: 효과크기 w ≥ w0 (계절 차이가 '작은 효과' 이상) vs H1: w < w0. p 작으면 '차이가 무시할 수준'."""
    chi2, _, dof, _ = stats.chi2_contingency(t.values, correction=False)
    n = t.values.sum()
    lam = n * w0 ** 2
    return {"w0": w0, "chi2": float(chi2), "df": int(dof), "n": int(n), "lambda": float(lam),
            "p_equivalence": float(stats.ncx2.cdf(chi2, dof, lam)),
            "w_observed": float(np.sqrt(chi2 / n))}


def cluster_logit_all(d, flag):
    x = d.assign(y=flag.astype(int), season=pd.Categorical(d.season, categories=SEASONS))
    m = smf.glm("y ~ C(season, Treatment('봄'))", data=x, family=sm.families.Binomial()).fit(
        cov_type="cluster", cov_kwds={"groups": pd.factorize(x.station_id)[0]})
    ci = m.conf_int()
    names = [k for k in m.params.index if k != "Intercept"]
    R = np.zeros((len(names), len(m.params)))
    for i, k in enumerate(names):
        R[i, list(m.params.index).index(k)] = 1
    w = m.wald_test(R, scalar=True)
    res = {k.replace("C(season, Treatment('봄'))", "").strip("[]T."): {
        "OR": float(np.exp(m.params[k])), "ci": [float(np.exp(ci.loc[k, 0])), float(np.exp(ci.loc[k, 1]))],
        "p": float(m.pvalues[k])} for k in names}
    res["joint_wald"] = {"chi2": float(w.statistic), "df": int(w.df_denom) if hasattr(w, "df_denom") and False else len(names),
                         "p": float(w.pvalue)}
    return res


def station_consistency(d, flag):
    rows = []
    for stn, g in d.groupby("station_id"):
        r = g.assign(f=flag[g.index]).groupby("season").f.mean().reindex(SEASONS) * 100
        rows.append({"station": NAME[stn], **r.round(2).to_dict(), "top": r.idxmax(),
                     "range_pp": float(r.max() - r.min())})
    return rows


def year_consistency(d, flag):
    x = d.assign(f=flag, sy=np.where(d.month == 12, d.year + 1, d.year))
    r = x.groupby(["sy", "season"]).f.mean().unstack().reindex(columns=SEASONS) * 100
    return r


def summary(d, flag):
    t = crosstab(d, flag)
    rate = (t["이상일"] / t.sum(1) * 100)
    c = chi_block(t)
    return {"table": t.to_dict("index"), "rate": rate.round(2).to_dict(),
            "range_pp": float(rate.max() - rate.min()), "chi": c, "equiv": equivalence_chi(t)}


def run():
    d0 = load_uvi()
    d = baseline_z(d0, drop_bad=True)
    new = d.z >= 1.5
    old = d.grade_low & (d.z >= 1.5)
    out = {"n_judged": int(len(d)), "years": [int(d.year.min()), int(d.year.max())],
           "n_excluded_gt15": int((d0.uvi_max > 15).sum())}
    out["main"] = summary(d, new)
    out["old_definition"] = summary(d, old)
    out["posthoc"] = posthoc(d, new)
    out["cluster_logit"] = cluster_logit_all(d, new)
    out["by_station"] = station_consistency(d, new)
    yc = year_consistency(d, new)
    out["by_season_year"] = {int(k): {s: (None if pd.isna(v) else round(float(v), 2)) for s, v in row.items()}
                             for k, row in yc.to_dict("index").items()}
    yc2 = yc.dropna()
    out["years_complete"] = int(len(yc2))
    out["years_top_count"] = yc2.idxmax(axis=1).value_counts().to_dict()
    out["stations_top_count"] = pd.Series([r["top"] for r in out["by_station"]]).value_counts().to_dict()
    # 이상 고값일 중 '보통 이하' 비율(등급 조건이 무엇을 걸러내는지)
    out["share_low_among_anomaly"] = (d[new].groupby("season").grade_low.mean().reindex(SEASONS) * 100).round(1).to_dict()
    out["share_low_all_days"] = (d.groupby("season").grade_low.mean().reindex(SEASONS) * 100).round(1).to_dict()
    out["season_mu"] = d.groupby("season").mu.median().reindex(SEASONS).round(2).to_dict()
    out["season_sd"] = d.groupby("season").sd.median().reindex(SEASONS).round(3).to_dict()
    out["monthly_rate"] = (d.assign(f=new).groupby("month").f.mean() * 100).round(2).to_dict()
    # 민감도
    sens = {}
    for z in (1.0, 2.0, 2.5):
        sens[f"z>={z}"] = summary(d, d.z >= z)
    dr = baseline_z(d0, robust=True, drop_bad=True)
    sens["강건 z(중앙값·MAD) ≥ 1.5"] = summary(dr, dr.z >= 1.5)
    sens["평년보다 지수 1 이상 높음"] = summary(d, d.uvi_max - d.mu >= 1.0)
    c = d[(d.year >= 2019) & (d.year <= 2025)]
    sens["2019~2025만"] = summary(c, c.z >= 1.5)
    db = baseline_z(d0, drop_bad=False)
    sens["이상값(>15) 포함"] = summary(db, db.z >= 1.5)
    out["sensitivity"] = sens
    return out


if __name__ == "__main__":
    o = run()
    conv = lambda x: x.item() if hasattr(x, "item") else str(x)
    json.dump(o, open(os.path.join(HERE, "h2_v2_results.json"), "w"), ensure_ascii=False, indent=1, default=conv)
    for k in ["n_judged", "years", "n_excluded_gt15", "main", "old_definition", "posthoc", "cluster_logit",
              "years_complete", "years_top_count", "stations_top_count", "share_low_among_anomaly", "share_low_all_days",
              "season_mu", "season_sd", "monthly_rate"]:
        print(k, json.dumps(o[k], ensure_ascii=False, default=conv))
    for k, v in o["sensitivity"].items():
        print("SENS", k, v["rate"], "V=", round(v["chi"]["cramers_v"], 4), "p=", v["chi"]["p"], "eq_p=", round(v["equiv"]["p_equivalence"], 4))
    for r in o["by_station"]:
        print(r)
    print(json.dumps(o["by_season_year"], ensure_ascii=False))
