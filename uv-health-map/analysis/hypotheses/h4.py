"""H4: 연평균 자외선이 높은 시도일수록 인구 10만 명당 L55(일광화상)·L57(광노화) 진료 인원이 많다."""
import json
from common import *
from scipy import stats
from h1 import station_means, fisher_ci, power_r, n_for_power

def disease(code):
    d = json.load(open(os.path.join(HERE, f"disease_{code}.json"), encoding="utf-8"))
    return d["year"], {r["name"]: r["per100k"] for r in d["regions"]}, {r["name"]: (r["patients"], r["population"]) for r in d["regions"]}

def sido_uvi(d, gyeongbuk="포항", years=(2019, 2025)):
    m, _ = station_means(d, *years)
    s = {}
    for stn, v in m.items():
        sido = SIDO[stn]
        if sido == "경북":
            if gyeongbuk == "포항" and stn != "138": continue
            if gyeongbuk == "울릉도" and stn != "115": continue
        s.setdefault(sido, []).append(v)
    return {k: float(np.mean(v)) for k, v in s.items()}

def exact_spearman_p(x, y, n_perm=200000, seed=1):
    rng = np.random.default_rng(seed); r0 = stats.spearmanr(x, y)[0]
    ry = stats.rankdata(y); rx = stats.rankdata(x)
    perm = np.array([np.corrcoef(rx, rng.permutation(ry))[0, 1] for _ in range(n_perm)])
    return float(np.mean(np.abs(perm) >= abs(r0) - 1e-12)), float(np.mean(perm >= r0 - 1e-12))

def boot_ci(x, y, B=20000, seed=2):
    rng = np.random.default_rng(seed); n = len(x); rs = []
    x, y = np.asarray(x), np.asarray(y)
    for _ in range(B):
        i = rng.integers(0, n, n)
        if len(set(x[i])) > 2:
            rs.append(stats.spearmanr(x[i], y[i])[0])
    return [float(np.nanpercentile(rs, 2.5)), float(np.nanpercentile(rs, 97.5))]

def block(u, rate, label):
    keys = sorted(set(u) & set(rate)); x = np.array([u[k] for k in keys]); y = np.array([rate[k] for k in keys])
    rho, p = stats.spearmanr(x, y); r, pp = stats.pearsonr(x, y); tau, pk = stats.kendalltau(x, y)
    pe2, pe1 = exact_spearman_p(x, y, 50000)
    out = {"label": label, "n": len(keys), "sidos": keys, "spearman": rho, "p": p, "perm_p_two": pe2, "perm_p_one_pos": pe1,
           "boot_ci95": boot_ci(x, y), "pearson": r, "pearson_p": pp, "pearson_ci95": fisher_ci(r, len(keys)),
           "kendall": tau, "kendall_p": pk, "log_pearson": stats.pearsonr(x, np.log(y))[0]}
    loo = [(k, stats.spearmanr(np.delete(x, i), np.delete(y, i))[0]) for i, k in enumerate(keys)]
    out["loo_range"] = [min(loo, key=lambda t: t[1]), max(loo, key=lambda t: t[1])]
    out["power_at_observed"] = power_r(rho if abs(rho) > 1e-6 else 1e-6, len(keys))
    out["n_needed_80pct"] = n_for_power(rho) if abs(rho) > 0.01 else None
    out["min_detectable_rho_80pct"] = float(np.tanh((stats.norm.ppf(.975) + stats.norm.ppf(.8)) / np.sqrt(len(keys) - 3)))
    return out

def poisson_check(u, counts, label, drop=None):
    """진료인원 수 ~ 음이항(최대우도, 과산포 추정), offset=log(인구). 계수 = 자외선지수 1 증가당 진료율 배수."""
    import warnings; warnings.filterwarnings("ignore")
    import statsmodels.api as sm
    keys = [k for k in sorted(set(u) & set(counts)) if k != drop]
    X = sm.add_constant(np.array([u[k] for k in keys])); y = np.array([counts[k][0] for k in keys])
    off = np.log([counts[k][1] for k in keys])
    po = sm.GLM(y, X, family=sm.families.Poisson(), offset=off).fit()
    m = sm.NegativeBinomial(y, X, offset=off).fit(disp=0)
    ci = np.exp(m.conf_int()[1])
    return {"label": label, "drop": drop, "n": len(keys), "poisson_dispersion": float(po.pearson_chi2 / po.df_resid),
            "nb_alpha": float(m.params[-1]), "rate_ratio_per_1uvi": float(np.exp(m.params[1])),
            "ci95": [float(ci[0]), float(ci[1])], "p": float(m.pvalues[1])}

def run():
    d = load_uvi(); out = {}
    u = sido_uvi(d); u25 = sido_uvi(d, years=(2025, 2025)); uavg = sido_uvi(d, gyeongbuk="평균")
    out["sido_uvi"] = {k: round(v, 3) for k, v in sorted(u.items(), key=lambda t: -t[1])}
    for code in ("L55", "L57"):
        yr, rate, cnt = disease(code)
        out[code] = {"year": yr, "rates": {k: rate[k] for k in sorted(u)},
                     "main": block(u, rate, "2019~2025 평균, 경북=포항"),
                     "uvi2025": block(u25, rate, "2025년 값"),
                     "gb_avg": block(uavg, rate, "경북=포항·울릉도 평균"),
                     "no_seoul": block({k: v for k, v in u.items() if k != "서울"}, rate, "서울 제외"),
                     "no_jeju": block({k: v for k, v in u.items() if k != "제주"}, rate, "제주 제외"),
                     "no_mokpo_sido": block({k: v for k, v in u.items() if k != "전남"}, rate, "전남(목포) 제외"),
                     "count_model": poisson_check(u, cnt, "음이항 회귀(인구 offset)"),
                     "count_model_no_jeju": poisson_check(u, cnt, "음이항 회귀, 제주 제외", drop="제주")}
    ex = {}
    for code in ("C43", "C44", "H25"):
        try:
            yr, rate, cnt = disease(code); b = block(u, rate, code)
            ex[code] = {"rho": b["spearman"], "p": b["p"], "p_bonf5": min(1, b["p"] * 5)}
        except Exception as e:
            ex[code] = str(e)
    out["exploratory_other_codes"] = ex
    l55 = disease("L55")[1]; l57 = disease("L57")[1]
    out["L55_vs_L57_rho"] = stats.spearmanr([l55[k] for k in sorted(u)], [l57[k] for k in sorted(u)])
    out["excluded_sidos"] = sorted(set(l55) - set(u))
    return out

if __name__ == "__main__":
    o = run()
    js = lambda x: x.item() if hasattr(x, "item") else (list(x) if isinstance(x, tuple) else str(x))
    json.dump(o, open(os.path.join(HERE, "h4_results.json"), "w"), ensure_ascii=False, indent=1, default=js)
    print("sido_uvi", o["sido_uvi"]); print("excluded", o["excluded_sidos"])
    for code in ("L55", "L57"):
        print(code, o[code]["rates"])
        for k in ("main", "uvi2025", "gb_avg", "no_seoul", "no_jeju", "no_mokpo_sido"):
            b = o[code][k]
            print(f"  {k}: n={b['n']} rho={b['spearman']:.3f} p={b['p']:.3f} perm2={b['perm_p_two']:.3f} perm1+={b['perm_p_one_pos']:.3f} boot={np.round(b['boot_ci95'],2)} r={b['pearson']:.3f}(p={b['pearson_p']:.3f}) tau={b['kendall']:.3f} loo={b['loo_range']} power={b['power_at_observed']:.2f} need={b['n_needed_80pct']} mdr={b['min_detectable_rho_80pct']:.2f}")
        print("  ", o[code]["count_model"]); print("  ", o[code]["count_model_no_jeju"])
    print(o["exploratory_other_codes"], o["L55_vs_L57_rho"])
