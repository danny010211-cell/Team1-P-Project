"""
연구 분석 2단계: 자외선 관측(UV-A·UV-B) + 기존 이상 판정 + ASOS 기상 결합 → analysis/data/model_dataset.csv

  analysis/.venv/bin/python analysis/build_dataset.py

- 자외선: data/uv_obs_daily.csv 의 quality_flag == ok 행만 (UV-A, UV-B)
- 판정: uv_obs.ObsStore.detect (서버·발표 화면과 같은 Z-score·IQR 판정을 그대로 사용)
- 기상: analysis/data/asos_daily.csv (같은 자외선 관측소·날짜에 붙임, 없으면 비워 둠)
"""
import json
import os
import sys

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

UV_CSV = os.path.join(ROOT, "data", "uv_obs_daily.csv")
ASOS_CSV = os.path.join(HERE, "data", "asos_daily.csv")
OUT_CSV = os.path.join(HERE, "data", "model_dataset.csv")
OUT_STATS = os.path.join(HERE, "data", "dataset_stats.json")
VARIABLES = ("UV-A", "UV-B")


def add_features(df):
    d = pd.to_datetime(df["date"])
    ang = 2 * np.pi * (d.dt.dayofyear - 1) / 365.25
    df = df.copy()
    df["doy_sin"], df["doy_cos"] = np.sin(ang), np.cos(ang)
    df["year"], df["month"] = d.dt.year, d.dt.month
    df["snow_flag"] = (df["snow_cm"].fillna(0) > 0).astype(int)
    return df


def judge_rows(df):
    import uv_obs
    store = uv_obs.ObsStore.from_csv(stations=uv_obs.load_stations())
    res = [store.detect(str(s), v, d) for s, v, d in zip(df["station_id"], df["variable"], df["date"])]
    df = df.copy()
    df["final_result"] = [r["final_result"] for r in res]
    df["z_result"] = [r["z_score_result"] for r in res]
    df["iqr_result"] = [r["iqr_result"] for r in res]
    df["z_score"] = [r["z_score"] for r in res]
    return df


def build(uv_csv=UV_CSV, asos_csv=ASOS_CSV, judge=True):
    uv = pd.read_csv(uv_csv, dtype={"station_id": str})
    uv = uv[(uv["quality_flag"] == "ok") & uv["variable"].isin(VARIABLES)]
    uv = uv[["date", "station_id", "station_name", "variable", "observed_value"]].rename(columns={"observed_value": "value"})
    if judge:
        uv = judge_rows(uv)
    wx = pd.read_csv(asos_csv, dtype={"uv_station": str, "asos_id": str}).rename(columns={"uv_station": "station_id"})
    df = uv.merge(wx, on=["date", "station_id"], how="left")
    df = add_features(df)
    has_wx = df["sun_hr"].notna() | df["ta_avg"].notna()
    stats = {"rows_uv": int(len(df)), "rows_no_weather": int((~has_wx).sum()), "rows_model": int(has_wx.sum())}
    return df.reset_index(drop=True), stats


def main():
    df, stats = build()
    stats.update({"stations": sorted(df["station_id"].unique(), key=int), "period": [df["date"].min(), df["date"].max()],
                  "by_variable": df["variable"].value_counts().to_dict(),
                  "by_final": df.groupby("variable")["final_result"].value_counts().unstack().fillna(0).astype(int).to_dict("index")})
    df.to_csv(OUT_CSV, index=False)
    with open(OUT_STATS, "w", encoding="utf-8") as f:
        json.dump(stats, f, ensure_ascii=False, indent=1)
    print(json.dumps({k: stats[k] for k in ("rows_uv", "rows_no_weather", "rows_model", "by_variable")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
