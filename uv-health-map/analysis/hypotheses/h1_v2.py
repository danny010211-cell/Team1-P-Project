"""H1(수정): 관측소 간 연평균 일최대 자외선지수의 차이는 위도보다 일조시간·운량으로 더 많이 설명된다.

자료: uvi_daily.csv(자외선, 10~14시 정시 5회 중 3회 이상) + data/asos_daily.csv(같은 지점 ASOS 일자료)
기간: 2019~2025 (15곳 모두 관측, 운량 자료도 모두 있음)
품질 관리: 자외선지수 > 15(국내에서 물리적으로 불가능한 값) 제외
"""
import itertools, json, os
from common import *
from scipy import stats
import statsmodels.api as sm
import statsmodels.formula.api as smf

ASOS = os.path.join(os.path.dirname(HERE), "data", "asos_daily.csv")


def load_merged():
    d = load_uvi()
    d = d[(d.year >= 2019) & (d.year <= 2025) & d.uvi_max.notna() & (d.uvi_max <= 15)].copy()
    a = pd.read_csv(ASOS, dtype={"uv_station": str})
    a["date"] = pd.to_datetime(a["date"])
    a = a.rename(columns={"uv_station": "station_id"})[["station_id", "date", "sun_hr", "sun_ratio", "cloud"]]
    m = d.merge(a, on=["station_id", "date"], how="left")
    return m


def station_table(m):
    """관측소별 평균. 자외선·일조율·운량이 모두 있는 날만, 연도별 평균(관측일 80% 이상 연도) → 연도 평균."""
    x = m.dropna(subset=["uvi_max", "sun_ratio", "cloud"])
    rows = []
    for (s, y), g in x.groupby(["station_id", "year"]):
        if len(g) >= 0.8 * pd.Timestamp(y, 12, 31).dayofyear:
            rows.append((s, y, g.uvi_max.mean(), g.sun_ratio.mean(), g.cloud.mean(), g.sun_hr.mean(), len(g)))
    ym = pd.DataFrame(rows, columns=["station_id", "year", "uvi", "sun_ratio", "cloud", "sun_hr", "n"])
    t = ym.groupby("station_id")[["uvi", "sun_ratio", "cloud", "sun_hr"]].mean()
    t["n_years"] = ym.groupby("station_id").size()
    st = u.load_stations(); ht = heights()
    t["lat"] = [st[s]["lat"] for s in t.index]
    t["alt"] = [ht[s] for s in t.index]
    t["name"] = [NAME[s] for s in t.index]
    return t, ym


def fit(t, cols):
    X = sm.add_constant(t[cols]) if cols else np.ones((len(t), 1))
    return sm.OLS(t["uvi"], X).fit()


def loocv_rmse(t, cols):
    err = []
    for s in t.index:
        tr, te = t.drop(index=s), t.loc[[s]]
        f = fit(tr, cols)
        Xte = sm.add_constant(te[cols], has_constant="add") if cols else np.ones((1, 1))
        err.append(float(te["uvi"].iloc[0] - np.asarray(f.predict(Xte))[0]))
    return float(np.sqrt(np.mean(np.square(err))))


def dominance(t, preds):
    """일반 우세도 분석(Shapley R²): 각 변수가 R²에 기여하는 몫. 합 = 전체 R²."""
    r2 = {(): 0.0}
    for k in range(1, len(preds) + 1):
        for c in itertools.combinations(preds, k):
            r2[c] = fit(t, list(c)).rsquared
    out = {}
    n = len(preds)
    from math import factorial
    for p in preds:
        others = [q for q in preds if q != p]
        val = 0.0
        for k in range(0, n):
            for c in itertools.combinations(others, k):
                w = factorial(k) * factorial(n - k - 1) / factorial(n)
                with_p = tuple(sorted(c + (p,), key=preds.index))
                val += w * (r2[with_p] - r2[tuple(sorted(c, key=preds.index))])
        out[p] = val
    return out


def model_row(t, cols):
    f = fit(t, cols)
    return {"vars": cols, "r2": f.rsquared, "adj_r2": f.rsquared_adj, "aic": f.aic, "bic": f.bic,
            "loocv_rmse": loocv_rmse(t, cols),
            "coef": {k: float(v) for k, v in f.params.items()},
            "p": {k: float(v) for k, v in f.pvalues.items()},
            "f_p": float(f.f_pvalue) if cols else None}


def partial_f(t, small, big):
    f0, f1 = fit(t, small), fit(t, big)
    F, p, df = f1.compare_f_test(f0)
    return {"from": small, "to": big, "F": float(F), "p": float(p), "df_diff": float(df),
            "delta_r2": f1.rsquared - f0.rsquared}


def clear_sky_lat(m, thr=80):
    """맑은 날(일조율 ≥ thr%)만: 관측소별로 달마다 평균 → 12개월 평균(맑은 날이 몰린 계절 차이를 없앰)."""
    x = m[(m.sun_ratio >= thr)]
    mm = x.groupby(["station_id", "month"]).uvi_max.mean().unstack()
    ok = mm.notna().sum(axis=1) == 12
    v = mm[ok].mean(axis=1)
    st = u.load_stations()
    lat = np.array([st[s]["lat"] for s in v.index])
    r, p = stats.pearsonr(lat, v.values); rho, ps = stats.spearmanr(lat, v.values)
    f = sm.OLS(v.values, sm.add_constant(lat)).fit()
    return {"thr": thr, "n": int(len(v)), "pearson_r": r, "pearson_p": p, "spearman_rho": rho, "spearman_p": ps,
            "b_lat": float(f.params[1]), "b_lat_ci95": list(map(float, f.conf_int()[1])), "r2": f.rsquared,
            "n_days": int(len(x)),
            "table": {NAME[s]: round(float(val), 3) for s, val in v.sort_values(ascending=False).items()}}


def daily_panel(m):
    """일 단위 회귀(달 고정효과, 관측소 군집 표준오차): 같은 달 안에서 위도·일조율·운량의 효과."""
    x = m.dropna(subset=["sun_ratio", "cloud"]).copy()
    st = u.load_stations()
    x["lat"] = x.station_id.map(lambda s: st[s]["lat"])
    x["ym"] = x.year.astype(str) + "-" + x.month.astype(str)
    out = {}
    for name, f in [("lat_only", "uvi_max ~ lat + C(ym)"),
                    ("weather_only", "uvi_max ~ sun_ratio + cloud + C(ym)"),
                    ("lat_weather", "uvi_max ~ lat + sun_ratio + cloud + C(ym)")]:
        r = smf.ols(f, data=x).fit(cov_type="cluster", cov_kwds={"groups": x.station_id})
        out[name] = {"r2": r.rsquared,
                     "coef": {k: float(r.params[k]) for k in ["lat", "sun_ratio", "cloud"] if k in r.params},
                     "ci95": {k: list(map(float, r.conf_int().loc[k])) for k in ["lat", "sun_ratio", "cloud"] if k in r.params},
                     "p": {k: float(r.pvalues[k]) for k in ["lat", "sun_ratio", "cloud"] if k in r.params}}
    base = smf.ols("uvi_max ~ C(ym)", data=x).fit().rsquared
    out["ym_only_r2"] = base
    out["n"] = int(len(x))
    return out


def run():
    m = load_merged()
    t, ym = station_table(m)
    out = {"n_days_merged": int(m.dropna(subset=["sun_ratio", "cloud"]).shape[0]),
           "n_excluded_gt15": None,
           "table": t.sort_values("uvi", ascending=False).round(3).reset_index().to_dict("records")}
    # 상관
    corr = {}
    for v in ["lat", "sun_ratio", "cloud", "sun_hr", "alt"]:
        r, p = stats.pearsonr(t[v], t.uvi); rho, ps = stats.spearmanr(t[v], t.uvi)
        corr[v] = {"pearson_r": r, "pearson_p": p, "spearman_rho": rho, "spearman_p": ps}
    out["corr_with_uvi"] = corr
    out["corr_lat_weather"] = {"lat_sun": stats.pearsonr(t.lat, t.sun_ratio)[0],
                               "lat_cloud": stats.pearsonr(t.lat, t.cloud)[0],
                               "sun_cloud": stats.pearsonr(t.sun_ratio, t.cloud)[0]}
    # 모형 비교
    models = {"M1_lat": ["lat"], "M2_sun": ["sun_ratio"], "M3_cloud": ["cloud"], "M4_weather": ["sun_ratio", "cloud"],
              "M5_all": ["lat", "sun_ratio", "cloud"]}
    out["models"] = {k: model_row(t, v) for k, v in models.items()}
    out["null_loocv_rmse"] = loocv_rmse(t, [])
    out["partial_f"] = {"add_weather_to_lat": partial_f(t, ["lat"], ["lat", "sun_ratio", "cloud"]),
                        "add_lat_to_weather": partial_f(t, ["sun_ratio", "cloud"], ["lat", "sun_ratio", "cloud"])}
    out["dominance"] = dominance(t, ["lat", "sun_ratio", "cloud"])
    # VIF
    X = sm.add_constant(t[["lat", "sun_ratio", "cloud"]])
    from statsmodels.stats.outliers_influence import variance_inflation_factor as vif
    out["vif"] = {c: float(vif(X.values, i)) for i, c in enumerate(X.columns) if c != "const"}
    # 부트스트랩: 날씨 모형 R² − 위도 모형 R² (관측소 재표집)
    rng = np.random.default_rng(42); diffs = []; dom_w = []
    idx = t.index.values
    for _ in range(5000):
        b = t.loc[rng.choice(idx, len(idx), replace=True)].reset_index(drop=True)
        if b.lat.nunique() < 4:
            continue
        try:
            diffs.append(fit(b, ["sun_ratio", "cloud"]).rsquared - fit(b, ["lat"]).rsquared)
        except Exception:
            pass
    diffs = np.array(diffs)
    out["boot_r2_diff"] = {"mean": float(diffs.mean()), "ci95": [float(np.percentile(diffs, 2.5)), float(np.percentile(diffs, 97.5))],
                           "p_le_0": float(np.mean(diffs <= 0)), "B": int(len(diffs))}
    # 한 관측소씩 빼기: 날씨 모형이 여전히 위도 모형보다 R²가 큰가
    loo = []
    for s in t.index:
        b = t.drop(index=s)
        loo.append((NAME[s], fit(b, ["lat"]).rsquared, fit(b, ["sun_ratio", "cloud"]).rsquared))
    out["loo"] = loo
    out["loo_weather_wins"] = int(sum(1 for _, a, b in loo if b > a))
    # 계절별(각 계절 평균으로 같은 비교)
    seas = {}
    for nm, ms in [("봄", [3, 4, 5]), ("여름", [6, 7, 8]), ("가을", [9, 10, 11]), ("겨울", [12, 1, 2])]:
        x = m[m.month.isin(ms)].dropna(subset=["sun_ratio", "cloud"])
        g = x.groupby(["station_id", "year"]).agg(uvi=("uvi_max", "mean"), sun_ratio=("sun_ratio", "mean"),
                                                  cloud=("cloud", "mean"), n=("uvi_max", "size"))
        g = g[g.n >= 0.8 * 90].groupby("station_id").mean()
        st = u.load_stations(); g["lat"] = [st[s]["lat"] for s in g.index]
        seas[nm] = {"n": int(len(g)), "r2_lat": fit(g, ["lat"]).rsquared, "r2_weather": fit(g, ["sun_ratio", "cloud"]).rsquared,
                    "r2_all": fit(g, ["lat", "sun_ratio", "cloud"]).rsquared,
                    "p_lat_in_all": float(fit(g, ["lat", "sun_ratio", "cloud"]).pvalues["lat"])}
    out["seasonal"] = seas
    # 맑은 날 위도 효과
    out["clear_sky"] = {str(th): clear_sky_lat(m, th) for th in (70, 80, 90)}
    # 일 단위 패널
    out["daily_panel"] = daily_panel(m)
    return out


if __name__ == "__main__":
    res = run()
    with open(os.path.join(HERE, "h1_v2_results.json"), "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1, default=float)
    print(json.dumps({k: res[k] for k in ["corr_with_uvi", "corr_lat_weather", "partial_f", "dominance", "vif",
                                          "boot_r2_diff", "loo_weather_wins", "seasonal"]}, ensure_ascii=False, indent=1, default=float))
    for k, v in res["models"].items():
        print(k, {kk: (round(vv, 3) if isinstance(vv, float) else vv) for kk, vv in v.items() if kk in ("r2", "adj_r2", "aic", "loocv_rmse", "f_p")}, {kk: round(vv, 4) for kk, vv in v["p"].items()})
    print("null loocv", res["null_loocv_rmse"])
    for th, c in res["clear_sky"].items():
        print("clear", th, {k: c[k] for k in ["n", "pearson_r", "pearson_p", "b_lat", "b_lat_ci95", "r2", "n_days"]})
    print(json.dumps(res["daily_panel"], ensure_ascii=False, indent=1, default=float))
    for r in res["table"]:
        print(r["name"], r["uvi"], r["sun_ratio"], r["cloud"], r["lat"], r["n_years"])
