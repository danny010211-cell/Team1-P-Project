"""H1: 남쪽(위도 낮음)일수록 연평균 일최대 자외선지수가 높다."""
import json
from common import *
from scipy import stats
import statsmodels.api as sm

def station_means(d, y0=2019, y1=2025, months=None, min_frac=0.8):
    x = d[(d.year >= y0) & (d.year <= y1) & d.uvi_max.notna()]
    if months:
        x = x[x.month.isin(months)]
    rows = []
    for (stn, y), g in x.groupby(["station_id", "year"]):
        days = pd.Timestamp(y, 12, 31).dayofyear if not months else \
            sum(pd.Timestamp(y, m, 1).days_in_month for m in months)
        if len(g) >= min_frac * days:
            rows.append((stn, y, g.uvi_max.mean(), len(g)))
    ym = pd.DataFrame(rows, columns=["station_id", "year", "mean", "n"])
    return ym.groupby("station_id")["mean"].mean(), ym

def fisher_ci(r, n):
    z, se = np.arctanh(r), 1 / np.sqrt(n - 3)
    return float(np.tanh(z - 1.96 * se)), float(np.tanh(z + 1.96 * se))

def power_r(r, n, alpha=0.05):
    z = abs(np.arctanh(r)) * np.sqrt(n - 3); c = stats.norm.ppf(1 - alpha / 2)
    return float(stats.norm.cdf(z - c) + stats.norm.cdf(-z - c))

def n_for_power(r, power=0.8, alpha=0.05):
    return int(np.ceil(((stats.norm.ppf(1 - alpha / 2) + stats.norm.ppf(power)) / np.arctanh(abs(r))) ** 2 + 3))

def corr_block(x, y):
    r, p = stats.pearsonr(x, y); rho, ps = stats.spearmanr(x, y); tau, pk = stats.kendalltau(x, y)
    return {"n": len(x), "pearson_r": r, "pearson_p": p, "pearson_ci95": fisher_ci(r, len(x)),
            "spearman_rho": rho, "spearman_p": ps, "kendall_tau": tau, "kendall_p": pk}

def run():
    d = load_uvi(); st = u.load_stations(); ht = heights()
    m, ym = station_means(d)
    df = pd.DataFrame({"uvi": m})
    df["lat"] = [st[s]["lat"] for s in df.index]; df["alt"] = [ht[s] for s in df.index]
    df["name"] = [NAME[s] for s in df.index]
    out = {"table": df.sort_values("uvi", ascending=False).round(3).reset_index().to_dict("records"),
           "years_used": ym.groupby("station_id").year.apply(list).to_dict()}
    out["main"] = corr_block(df.lat, df.uvi)
    X = sm.add_constant(df[["lat"]]); f = sm.OLS(df.uvi, X).fit()
    out["ols"] = {"b0": f.params["const"], "b_lat": f.params["lat"], "p": f.pvalues["lat"], "r2": f.rsquared,
                  "ci95_b_lat": list(f.conf_int().loc["lat"]), "shapiro_resid_p": stats.shapiro(f.resid).pvalue}
    infl = f.get_influence(); cd = infl.cooks_distance[0]
    out["cooks"] = sorted([(NAME[s], float(c)) for s, c in zip(df.index, cd)], key=lambda t: -t[1])[:3]
    X2 = sm.add_constant(df[["lat", "alt"]]); f2 = sm.OLS(df.uvi, X2).fit()
    out["ols_alt"] = {"b_lat": f2.params["lat"], "p_lat": f2.pvalues["lat"], "b_alt": f2.params["alt"],
                      "p_alt": f2.pvalues["alt"], "r2": f2.rsquared}
    isl = df.drop(index=[s for s in ["13", "115"] if s in df.index])
    out["no_islands"] = corr_block(isl.lat, isl.uvi)
    isl2 = df.drop(index=[s for s in ["13", "115", "132"] if s in df.index])
    out["no_islands_anmyeon"] = corr_block(isl2.lat, isl2.uvi)
    # 한 관측소씩 빼기
    loo = []
    for s in df.index:
        x = df.drop(index=s); r, p = stats.pearsonr(x.lat, x.uvi); loo.append((NAME[s], r, p))
    out["loo_min_p"] = min(loo, key=lambda t: t[2]); out["loo_max_p"] = max(loo, key=lambda t: t[2])
    # 순열검정(정확도 높은 p)
    rng = np.random.default_rng(42); r0 = stats.pearsonr(df.lat, df.uvi)[0]
    perm = [stats.pearsonr(rng.permutation(df.lat.values), df.uvi)[0] for _ in range(20000)]
    out["perm_p_two_sided"] = float(np.mean(np.abs(perm) >= abs(r0)))
    out["perm_p_one_sided_neg"] = float(np.mean(np.array(perm) <= r0))
    out["one_sided_pearson_p"] = out["main"]["pearson_p"] / 2
    # 검정력
    out["power_at_observed_r"] = power_r(r0, len(df)); out["n_needed_80pct"] = n_for_power(r0)
    # 계절별
    seas = {}
    for nm, ms in [("봄", [3, 4, 5]), ("여름", [6, 7, 8]), ("가을", [9, 10, 11]), ("겨울", [12, 1, 2])]:
        mm, _ = station_means(d, months=ms)
        seas[nm] = corr_block(np.array([st[s]["lat"] for s in mm.index]), mm.values)
    out["seasonal"] = seas
    # 다른 요약값: 맑은 날에 가까운 상위 10% 값(구름 영향 줄이기)
    x = d[(d.year >= 2019) & (d.year <= 2025) & d.uvi_max.notna()]
    p90 = x.groupby("station_id").uvi_max.quantile(0.9)
    out["p90"] = corr_block(np.array([st[s]["lat"] for s in p90.index]), p90.values)
    summer_p90 = x[x.month.isin([6, 7, 8])].groupby("station_id").uvi_max.quantile(0.9)
    out["summer_p90"] = corr_block(np.array([st[s]["lat"] for s in summer_p90.index]), summer_p90.values)
    # 연도별 상관 (일관성)
    yr = {}
    for y, g in ym.groupby("year"):
        g = g.set_index("station_id")
        if len(g) >= 10:
            yr[int(y)] = corr_block(np.array([st[s]["lat"] for s in g.index]), g["mean"].values)
    out["by_year"] = yr
    return out

if __name__ == "__main__":
    o = run()
    json.dump(o, open(os.path.join(HERE, "h1_results.json"), "w"), ensure_ascii=False, indent=1, default=float)
    print(json.dumps({k: o[k] for k in ["main", "ols", "ols_alt", "no_islands", "no_islands_anmyeon", "cooks",
                                         "loo_min_p", "loo_max_p", "perm_p_two_sided", "perm_p_one_sided_neg",
                                         "one_sided_pearson_p", "power_at_observed_r", "n_needed_80pct"]},
                     ensure_ascii=False, default=float, indent=0))
    for s, b in o["seasonal"].items(): print(s, round(b["pearson_r"], 3), round(b["pearson_p"], 3), round(b["spearman_rho"], 3))
    print("p90", round(o["p90"]["pearson_r"], 3), round(o["p90"]["pearson_p"], 3), "summer_p90", round(o["summer_p90"]["pearson_r"], 3), round(o["summer_p90"]["pearson_p"], 3))
    for y, b in o["by_year"].items(): print(y, b["n"], round(b["pearson_r"], 3), round(b["pearson_p"], 3))
    for r in o["table"]: print(r)
