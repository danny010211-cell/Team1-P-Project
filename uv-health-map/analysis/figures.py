"""
연구 분석 4단계: 발표용 그림 → analysis/figures/*.png

  analysis/.venv/bin/python analysis/figures.py

숫자는 모두 results.json · model_dataset.csv · test_predictions.csv · data/uv_obs_summary.json 에서 읽는다.
"""
import json
import os
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
FIG = os.path.join(HERE, "figures")

# 색: dataviz 기준 팔레트(밝은 화면)
BLUE, ORANGE, AQUA, YELLOW, MAGENTA, GREEN, VIOLET, RED = "#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"
GRAY, INK, INK2 = "#b8b8b8", "#191919", "#666666"
VERDICT = [("normal", "정상", "#9dc8f7"), ("high", "높은 이상 후보", RED), ("low", "낮은 이상 후보", BLUE),
           ("discordant", "방법 간 불일치", YELLOW), ("undetermined", "판정 보류", GRAY)]

plt.rcParams.update({
    "font.family": "AppleGothic", "axes.unicode_minus": False, "font.size": 12,
    "axes.edgecolor": "#cccccc", "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2,
    "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True, "grid.color": "#ececec",
    "grid.linewidth": 0.8, "axes.axisbelow": True, "figure.dpi": 200, "savefig.bbox": "tight",
    "axes.titlesize": 14, "axes.titleweight": "bold", "axes.titlecolor": INK, "legend.frameon": False,
})


def save(fig, name):
    fig.savefig(os.path.join(FIG, name), facecolor="white")
    plt.close(fig)


def load():
    res = json.load(open(os.path.join(HERE, "results.json"), encoding="utf-8"))
    summ = json.load(open(os.path.join(ROOT, "data", "uv_obs_summary.json"), encoding="utf-8"))
    df = pd.read_csv(os.path.join(HERE, "data", "model_dataset.csv"), dtype={"station_id": str})
    pred = pd.read_csv(os.path.join(HERE, "data", "test_predictions.csv"), dtype={"station_id": str})
    return res, summ, df, pred


def fig_data_coverage(summ):
    cov = summ["coverage"]
    names = {s["id"]: s["name"] for s in summ["stations"]}
    sids = sorted([s for s in cov if sum(cov[s].values()) >= 365], key=int)
    years = [str(y) for y in range(2016, 2027)]
    m = np.array([[cov[s].get(y, 0) for y in years] for s in sids])
    fig, ax = plt.subplots(figsize=(9, 5.6))
    im = ax.imshow(m, cmap="Blues", vmin=0, vmax=366, aspect="auto")
    ax.set_xticks(range(len(years)), years)
    ax.set_yticks(range(len(sids)), [names.get(s, s) for s in sids])
    ax.grid(False)
    for i in range(m.shape[0]):
        for j in range(m.shape[1]):
            ax.text(j, i, m[i, j] if m[i, j] else "", ha="center", va="center", fontsize=7.5,
                    color="white" if m[i, j] > 250 else INK2)
    cb = fig.colorbar(im, ax=ax, fraction=0.03)
    cb.set_label("유효 관측 일수(자외선지수)")
    ax.set_title("관측소·연도별 유효 관측 일수", loc="left")
    save(fig, "fig_data_coverage.png")


def fig_seasonal(df):
    g = df.groupby(["variable", "month"])["value"].mean().unstack(0)
    fig, axes = plt.subplots(1, 2, figsize=(10, 4))
    for ax, var, col, unit in [(axes[0], "UV-B", ORANGE, "MED"), (axes[1], "UV-A", VIOLET, "J/cm²")]:
        ax.plot(g.index, g[var], color=col, lw=2, marker="o", ms=6)
        pk = g[var].idxmax()
        ax.annotate(f"최고 {pk}월", (pk, g[var][pk]), textcoords="offset points", xytext=(0, 9), ha="center", color=INK, fontsize=11)
        ax.set_xticks(range(1, 13))
        ax.set_xlabel("월")
        ax.set_title(f"{var} 월평균 ({unit})", loc="left")
        ax.set_ylim(0, g[var].max() * 1.2)
    save(fig, "fig_seasonal.png")


def fig_verdicts(summ):
    fig, ax = plt.subplots(figsize=(10, 3.6))
    vars_ = ["UVI", "UV-B", "UV-A"]
    labels = {"UVI": "자외선지수", "UV-B": "UV-B", "UV-A": "UV-A"}
    for i, v in enumerate(vars_):
        c = summ["byVariable"][v]
        tot = sum(c.values())
        left = 0
        for k, name, col in VERDICT:
            w = c.get(k, 0) / tot * 100
            ax.barh(i, w, left=left, color=col, height=0.55, edgecolor="white", linewidth=2, label=name if i == 0 else None)
            if w >= 4:
                ax.text(left + w / 2, i, f"{w:.1f}%", ha="center", va="center", fontsize=10, color=INK)
            left += w
        ax.text(101, i, f"n={tot:,}", va="center", fontsize=10, color=INK2)
    ax.set_yticks(range(3), [labels[v] for v in vars_])
    ax.set_xlim(0, 112)
    ax.set_xlabel("비율(%)")
    ax.grid(axis="y", visible=False)
    ax.legend(ncol=5, loc="upper center", bbox_to_anchor=(0.5, -0.28), fontsize=10)
    ax.set_title("최종 판정 분포 (관측소×날짜, 2016~2026)", loc="left")
    save(fig, "fig_verdicts.png")


def fig_anomaly_month(res):
    fig, ax = plt.subplots(figsize=(10, 4))
    for var, col in [("UV-B", ORANGE), ("UV-A", VIOLET)]:
        mon = res["anomaly_rates"][var]["monthly"]
        ms = sorted(int(m) for m in mon)
        ax.plot(ms, [mon[str(m)]["cand"] * 100 for m in ms], color=col, lw=2, marker="o", ms=6, label=var)
    ax.set_xticks(range(1, 13))
    ax.set_xlabel("월")
    ax.set_ylabel("이상 후보 비율(%)")
    ax.set_title("월별 이상 후보(높음+낮음) 비율, 판정 가능한 날 기준 (불일치 제외)", loc="left")
    ax.legend()
    ax.set_ylim(0, None)
    save(fig, "fig_anomaly_month.png")


def fig_model_compare(res):
    rows = [("UV-B\n(전체)", res["variables"]["UV-B"]["base"]["r2"], res["variables"]["UV-B"]["full"]["r2"]),
            ("UV-B\n(목포 제외)", res["variables"]["UV-B"]["base_excluding_165"]["r2"], res["variables"]["UV-B"]["full_excluding_165"]["r2"]),
            ("UV-A\n(전체)", res["variables"]["UV-A"]["base"]["r2"], res["variables"]["UV-A"]["full"]["r2"])]
    x = np.arange(len(rows))
    fig, ax = plt.subplots(figsize=(8.5, 4.4))
    b1 = ax.bar(x - 0.18, [r[1] for r in rows], 0.34, color="#9dc8f7", label="기준 모형 (계절+관측소)")
    b2 = ax.bar(x + 0.18, [r[2] for r in rows], 0.34, color=BLUE, label="기상 모형 (기준+기상 9개)")
    for bars in (b1, b2):
        for b in bars:
            ax.text(b.get_x() + b.get_width() / 2, b.get_height() + 0.015, f"{b.get_height():.2f}", ha="center", fontsize=11, color=INK)
    ax.set_xticks(x, [r[0] for r in rows])
    ax.set_ylim(0, 1)
    ax.set_ylabel("시험 R² (2024~2026)")
    ax.grid(axis="x", visible=False)
    ax.legend(loc="upper left")
    ax.set_title("기상 변수를 넣으면 설명력이 얼마나 오르나", loc="left")
    save(fig, "fig_model_compare.png")


def fig_importance(res, var="UV-B", name="fig_importance.png"):
    imp = [i for i in res["variables"][var]["importance"]][:9][::-1]
    fig, ax = plt.subplots(figsize=(8, 4.6))
    cols = [BLUE if i["feature"] not in ("doy_sin", "doy_cos", "station") else GRAY for i in imp]
    ax.barh([i["name"] for i in imp], [i["mean"] for i in imp], xerr=[i["std"] for i in imp], color=cols, height=0.6,
            error_kw={"ecolor": INK2, "lw": 1})
    ax.set_xlabel("순열 중요도 (값을 섞었을 때 R² 감소)")
    ax.grid(axis="y", visible=False)
    ax.set_title(f"{var} 모형에서 중요한 변수 (파랑=기상, 회색=계절·관측소)", loc="left")
    save(fig, name)


def fig_pred_vs_obs(pred):
    fig, axes = plt.subplots(1, 2, figsize=(10, 4.6))
    for ax, var, col in [(axes[0], "UV-B", ORANGE), (axes[1], "UV-A", VIOLET)]:
        d = pred[pred["variable"] == var]
        mok = d["station_id"] == "165"
        ax.scatter(d.loc[~mok, "pred"], d.loc[~mok, "value"], s=4, alpha=0.25, color=col, lw=0, label="다른 관측소")
        ax.scatter(d.loc[mok, "pred"], d.loc[mok, "value"], s=10, alpha=0.8, color=INK, lw=0, label="목포")
        hi = np.nanpercentile(d["value"], 99.9) * 1.1
        ax.plot([0, hi], [0, hi], color=INK2, lw=1, ls="--")
        ax.set_xlim(0, hi)
        ax.set_ylim(0, hi)
        ax.set_xlabel("모형 예측값")
        ax.set_ylabel("실제 관측값")
        ax.set_title(f"{var} 시험 기간 예측 vs 관측", loc="left")
        leg = ax.legend(loc="upper left", fontsize=10, markerscale=2)
        for h in leg.legend_handles:
            h.set_alpha(1)
    save(fig, "fig_pred_vs_obs.png")


def fig_residual_by_verdict(res):
    fig, axes = plt.subplots(1, 3, figsize=(14, 4.2), sharey=True)
    panels = [(axes[0], "UV-B", "residual_table", "UV-B 전체"), (axes[1], "UV-B", "residual_table_excluding_165", "UV-B 목포 제외"),
              (axes[2], "UV-A", "residual_table", "UV-A 전체")]
    for ax, var, key, title in panels:
        rt = res["variables"][var][key]
        ks = [k for k, _, _ in VERDICT if k in rt]
        names = {k: n for k, n, _ in VERDICT}
        colsd = {k: c for k, _, c in VERDICT}
        vals = [rt[k]["ratio"] * 100 for k in ks]
        bars = ax.bar([names[k].replace(" ", "\n", 1) for k in ks], vals, color=[colsd[k] for k in ks], width=0.55)
        for b, k in zip(bars, ks):
            ax.text(b.get_x() + b.get_width() / 2, b.get_height() + 1, f"{rt[k]['unexplained']}/{rt[k]['n']}", ha="center", fontsize=10, color=INK)
        ax.set_ylim(0, 100)
        ax.tick_params(axis="x", labelsize=10)
        ax.grid(axis="x", visible=False)
        ax.set_title(title, loc="left")
    axes[0].set_ylabel("기상으로 설명 안 되는 날(%)")
    fig.suptitle("판정별 '기상으로 설명되지 않는 날'(같은 달 안에서 표준화한 잔차 |r|≥2) 비율", x=0.01, y=1.06, ha="left", fontsize=14, fontweight="bold")
    save(fig, "fig_residual_by_verdict.png")


def fig_case():
    import uv_obs
    store = uv_obs.ObsStore.from_csv(stations=uv_obs.load_stations())
    sid, var, iso = "108", "UV-B", "2024-01-25"
    b = store.baseline(sid, var, iso)
    r = store.detect(sid, var, iso)
    vals = np.array(b["values"], dtype=float)
    fig, ax = plt.subplots(figsize=(9, 4))
    ax.hist(vals, bins=30, color="#9dc8f7", edgecolor="white")
    lo, hi = r["iqr_lower_bound"], r["iqr_upper_bound"]
    ax.axvspan(max(lo, 0), hi, color=AQUA, alpha=0.12, label="IQR 정상 범위")
    ax.axvline(r["historical_mean"], color=INK2, ls="--", lw=1.2, label=f"과거 평균 {r['historical_mean']:.3f}")
    ax.axvline(r["observed_value"], color=RED, lw=2.4, label=f"그날 값 {r['observed_value']:.3f} (Z={r['z_score']:.2f})")
    ax.set_xlabel("UV-B 하루 값 (MED)")
    ax.set_ylabel("과거 같은 시기 일수")
    ax.legend(loc="upper right", fontsize=10)
    ax.set_title(f"사례: 서울 {iso} — 과거 {len(vals)}일과 비교", loc="left")
    save(fig, "fig_case.png")
    return {"n": len(vals), "value": r["observed_value"], "mean": r["historical_mean"], "z": r["z_score"],
            "upper": hi, "final": r["final_result"]}


def fig_mokpo(df):
    d = df[(df["station_id"] == "165") & (df["variable"] == "UV-B")].copy()
    d["date"] = pd.to_datetime(d["date"])
    fig, ax = plt.subplots(figsize=(10, 3.8))
    ax.plot(d["date"], d["value"], color=INK2, lw=0.6)
    sp = d[d["value"] > 1.5]
    ax.scatter(sp["date"], sp["value"], color=RED, s=14, zorder=3, label=f"1.5 MED 초과 {len(sp)}일")
    ax.set_ylabel("UV-B 하루 값 (MED)")
    ax.legend(loc="upper left")
    ax.set_title("목포 관측소 UV-B: 2026년에 특히 큰 값이 반복됨", loc="left")
    save(fig, "fig_mokpo.png")


def main():
    os.makedirs(FIG, exist_ok=True)
    res, summ, df, pred = load()
    fig_data_coverage(summ)
    fig_seasonal(df)
    fig_verdicts(summ)
    fig_anomaly_month(res)
    fig_model_compare(res)
    fig_importance(res)
    fig_importance(res, "UV-A", "fig_importance_uva.png")
    fig_pred_vs_obs(pred)
    fig_residual_by_verdict(res)
    case = fig_case()
    fig_mokpo(df)
    res["case_seoul_20240125"] = case
    with open(os.path.join(HERE, "results.json"), "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1, default=str)
    print(sorted(os.listdir(FIG)))


if __name__ == "__main__":
    main()
