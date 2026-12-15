"""
연구 분석 3단계: 기상요인 랜덤포레스트 + 이상 판정 통계 → analysis/results.json

  analysis/.venv/bin/python analysis/model.py

질문 2 "이상일은 그날 기상으로 설명되는가?"
- 기준 모형: 계절(연중 날짜 sin·cos) + 관측소만
- 기상 모형: 기준 + 일조·일조율·운량·강수·적설·기온·습도 (일사량은 자외선과 같은 복사량이라 주 모형에서 제외, 보조로 따로 보고)
- 시간 분할: 2016~2023 학습 / 2024~2026-12-09 시험 (미래 자료가 학습에 섞이지 않음)
- 시험 기간 표준화 잔차 |r| ≥ 2 = 기상으로 설명되지 않는 날
"""
import json
import os
import time

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.inspection import permutation_importance
from sklearn.metrics import cohen_kappa_score, mean_absolute_error, mean_squared_error, r2_score

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATASET = os.path.join(HERE, "data", "model_dataset.csv")
STATS = os.path.join(HERE, "data", "dataset_stats.json")
OUT = os.path.join(HERE, "results.json")
PRED_OUT = os.path.join(HERE, "data", "test_predictions.csv")

SPLIT_DATE = "2024-01-01"
RESID_LIMIT = 2.0
FEATURES_WX = ["sun_hr", "sun_ratio", "cloud", "rain", "snow_cm", "snow_flag", "ta_avg", "ta_max", "rh"]
SEASON = ["doy_sin", "doy_cos"]
FEATURE_KO = {"sun_hr": "일조시간", "sun_ratio": "일조율", "cloud": "평균 운량", "rain": "강수량", "snow_cm": "적설 깊이",
              "snow_flag": "적설 유무", "ta_avg": "평균기온", "ta_max": "최고기온", "rh": "평균 습도", "solar": "일사량",
              "doy_sin": "계절(sin)", "doy_cos": "계절(cos)", "station": "관측소"}
DETERMINED = ["normal", "high", "low", "discordant"]


def time_split(df):
    return df[df["date"] < SPLIT_DATE], df[df["date"] >= SPLIT_DATE]


def cohen_kappa(a, b):
    return float(cohen_kappa_score(list(a), list(b)))


def residual_table(test_df, std_resid):
    out = {}
    fr = test_df["final_result"].to_numpy()
    big = np.abs(np.asarray(std_resid)) >= RESID_LIMIT
    for k in DETERMINED:
        m = fr == k
        n = int(m.sum())
        if n == 0:
            continue
        u = int((big & m).sum())
        out[k] = {"n": n, "unexplained": u, "ratio": round(u / n, 4)}
    return out


def unexplained_by_station(out):
    """시험 기간 이상 후보(높음·낮음) 중 기상으로 설명되지 않는(|r|≥2) 날을 관측소별로 센다."""
    a = out[out["final_result"].isin(["high", "low"])].copy()
    a["big"] = a["std_resid"].abs() >= RESID_LIMIT
    rows = [{"id": str(s), "name": n, "anomalies": int(len(g)), "unexplained": int(g["big"].sum())}
            for (s, n), g in a.groupby(["station_id", "station_name"])]
    return sorted(rows, key=lambda r: (-r["unexplained"], -r["anomalies"]))


def metrics_excluding(out, station, pred_col="pred"):
    """한 관측소를 뺀 시험 성능 (민감도 분석)."""
    d = out[out["station_id"].astype(str) != str(station)]
    return {"n": int(len(d)), **metrics(d["value"].to_numpy(), d[pred_col].to_numpy())}


def standardize(x):
    x = np.asarray(x, dtype=float)
    return (x - x.mean()) / x.std(ddof=1)


def standardize_by_month(x, dates):
    """같은 달(1~12월) 안에서 표준화. 잔차의 크기가 계절에 따라 달라 한 해 전체 표준편차를 쓰면
    잔차가 작은 겨울의 이상이 자동으로 '설명됨'이 되는 문제를 막는다."""
    x = pd.Series(np.asarray(x, dtype=float))
    m = pd.to_datetime(pd.Series(list(dates))).dt.month.to_numpy()
    g = x.groupby(m)
    return ((x - g.transform("mean")) / g.transform(lambda v: v.std(ddof=1))).to_numpy()


def residual_table_excluding(out, station):
    """한 관측소를 빼고 잔차를 다시 표준화한 판정별 표 (그 관측소의 큰 잔차가 기준을 부풀리는 문제 확인용)."""
    d = out[out["station_id"].astype(str) != str(station)]
    return residual_table(d, standardize_by_month(d["value"].to_numpy() - d["pred"].to_numpy(), d["date"]))


def metrics(y, p):
    return {"r2": round(float(r2_score(y, p)), 4), "mae": round(float(mean_absolute_error(y, p)), 5),
            "rmse": round(float(np.sqrt(mean_squared_error(y, p))), 5)}


def design(df, features, stations):
    X = df[features].copy()
    for s in stations:
        X[f"stn_{s}"] = (df["station_id"].astype(str) == s).astype(int)
    return X


def fit(Xtr, ytr):
    m = RandomForestRegressor(n_estimators=300, min_samples_leaf=5, random_state=42, n_jobs=-1)
    return m.fit(Xtr, ytr)


def analyse_variable(df, var):
    d = df[df["variable"] == var].copy()
    need = FEATURES_WX + SEASON + ["value"]
    rows_before = len(d)
    d = d.dropna(subset=need)
    stations = sorted(d["station_id"].astype(str).unique(), key=int)
    tr, te = time_split(d)
    ytr, yte = tr["value"].to_numpy(), te["value"].to_numpy()
    res = {"rows": rows_before, "rows_used": len(d), "rows_dropped_missing_weather": rows_before - len(d),
           "train_rows": len(tr), "test_rows": len(te), "train_period": [tr["date"].min(), tr["date"].max()],
           "test_period": [te["date"].min(), te["date"].max()]}

    base = fit(design(tr, SEASON, stations), ytr)
    p_base = base.predict(design(te, SEASON, stations))
    full_cols = SEASON + FEATURES_WX
    full = fit(design(tr, full_cols, stations), ytr)
    Xte = design(te, full_cols, stations)
    p_full = full.predict(Xte)
    res["base"], res["full"] = metrics(yte, p_base), metrics(yte, p_full)

    # 보조: 일사량까지 넣은 모형 (일사량이 있는 행만)
    ds = d.dropna(subset=["solar"])
    trs, tes = time_split(ds)
    sol = fit(design(trs, full_cols + ["solar"], stations), trs["value"].to_numpy())
    res["with_solar"] = metrics(tes["value"].to_numpy(), sol.predict(design(tes, full_cols + ["solar"], stations)))

    # 순열 중요도 (시험 자료, 관측소 열은 하나로 묶어 보고)
    rng = np.random.RandomState(42)
    idx = rng.choice(len(Xte), size=min(6000, len(Xte)), replace=False)
    pi = permutation_importance(full, Xte.iloc[idx], yte[idx], n_repeats=5, random_state=42, n_jobs=-1)
    imp = {}
    for c, m, s in zip(Xte.columns, pi.importances_mean, pi.importances_std):
        k = "station" if c.startswith("stn_") else c
        a = imp.setdefault(k, [0.0, 0.0])
        a[0] += m
        a[1] = max(a[1], s)
    res["importance"] = sorted([{"feature": k, "name": FEATURE_KO.get(k, k), "mean": round(v[0], 5), "std": round(v[1], 5)}
                                for k, v in imp.items()], key=lambda x: -x["mean"])

    # 잔차: 시험 기간 표준화 잔차
    resid = yte - p_full
    std_r = standardize_by_month(resid, te["date"])
    res["residual_table_global_sd"] = residual_table(te, standardize(resid))  # 비교용: 한 해 전체 표준편차(이전 방식)
    res["residual_sd"] = round(float(resid.std(ddof=1)), 5)
    res["residual_table"] = residual_table(te, std_r)
    det = te["final_result"].isin(DETERMINED)
    anom = te["final_result"].isin(["high", "low"])
    res["residual_summary"] = {
        "test_determined": int(det.sum()), "test_anomaly_high_low": int(anom.sum()),
        "anomaly_explained_ratio": round(float((np.abs(std_r[anom.to_numpy()]) < RESID_LIMIT).mean()), 4) if anom.any() else None,
        "normal_unexplained_ratio": res["residual_table"].get("normal", {}).get("ratio"),
    }
    out = te[["date", "station_id", "station_name", "variable", "value", "final_result", "z_score"] + FEATURES_WX].copy()
    out["pred"], out["pred_base"], out["std_resid"] = p_full, p_base, std_r
    res["unexplained_by_station"] = unexplained_by_station(out)
    res["full_excluding_165"] = metrics_excluding(out, "165")
    res["base_excluding_165"] = metrics_excluding(out, "165", "pred_base")
    res["residual_table_excluding_165"] = residual_table_excluding(out, "165")
    return res, out


def anomaly_rates(df):
    d = df[df["final_result"].isin(DETERMINED)].copy()
    d["anom"] = d["final_result"] != "normal"
    d["hi"], d["lo"] = d["final_result"] == "high", d["final_result"] == "low"
    d["cand"] = d["hi"] | d["lo"]          # 이상 후보 = 두 방법이 모두 이상(불일치 제외)
    out = {}
    for var, g in d.groupby("variable"):
        mon = g.groupby("month").agg(n=("anom", "size"), anom=("anom", "mean"), high=("hi", "mean"), low=("lo", "mean"), cand=("cand", "mean"))
        stn = g.groupby(["station_id", "station_name"]).agg(n=("anom", "size"), anom=("anom", "mean"), cand=("cand", "mean"))
        out[var] = {"monthly": {int(m): {k: round(float(v), 4) if k != "n" else int(v) for k, v in r.items()} for m, r in mon.iterrows()},
                    "station": [{"id": str(s), "name": n, "n": int(r["n"]), "anom": round(float(r["anom"]), 4), "cand": round(float(r["cand"]), 4)} for (s, n), r in stn.iterrows()],
                    "overall": round(float(g["anom"].mean()), 4), "overall_cand": round(float(g["cand"].mean()), 4), "determined": int(len(g))}
    return out


def kappa_block(df):
    out = {}
    for var, g in df[df["z_result"].isin(["normal", "high", "low"]) & df["iqr_result"].isin(["normal", "high", "low"])].groupby("variable"):
        agree = float((g["z_result"] == g["iqr_result"]).mean())
        out[var] = {"n": int(len(g)), "kappa": round(cohen_kappa(g["z_result"], g["iqr_result"]), 4), "agreement": round(agree, 4),
                    "crosstab": pd.crosstab(g["z_result"], g["iqr_result"]).to_dict()}
    return out


def run(dataset_csv=DATASET):
    t0 = time.time()
    df = pd.read_csv(dataset_csv, dtype={"station_id": str})
    stats = json.load(open(STATS, encoding="utf-8"))
    results = {"generated": time.strftime("%Y-%m-%d"), "split_date": SPLIT_DATE, "resid_limit": RESID_LIMIT,
               "features_weather": [FEATURE_KO[f] for f in FEATURES_WX], "dataset": stats, "variables": {}}
    preds = []
    for var in ("UV-B", "UV-A"):
        r, p = analyse_variable(df, var)
        results["variables"][var] = r
        preds.append(p)
        print(f"{var}: base R2={r['base']['r2']} full R2={r['full']['r2']} +solar R2={r['with_solar']['r2']}  test={r['test_rows']}")
    results["anomaly_rates"] = anomaly_rates(df)
    results["kappa_z_iqr"] = kappa_block(df)
    results["seconds"] = round(time.time() - t0, 1)
    pd.concat(preds).to_csv(PRED_OUT, index=False)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=1, default=str)
    return results


if __name__ == "__main__":
    run()
