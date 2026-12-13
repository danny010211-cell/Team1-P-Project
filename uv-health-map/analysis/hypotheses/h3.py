"""H3: 겨울 강원(강릉) 관측값에 WHO 눈 반사·고도 보정을 적용하면 '높음'(반올림 ≥6) 이상인 날이 크게 늘어난다."""
import json, glob
from common import *
from scipy import stats

def M(reflect, alt_m):
    return (1 + reflect) * (1 + 0.1 * alt_m / 1000)

SCEN = [("보정 없음", 0.0, 0), ("눈(평지)", 0.8, 0), ("눈+대관령 772m", 0.8, 772),
        ("눈+스키장 1,000m", 0.8, 1000), ("눈+대청봉 1,708m", 0.8, 1708)]

def mcnemar_exact(before, after):
    b = int((before & ~after).sum()); c = int((~before & after).sum())
    p = stats.binomtest(c, b + c, 0.5).pvalue if b + c else 1.0
    return {"b_high_to_not": b, "c_not_to_high": c, "p_exact": p}

def snow_days():
    """북강릉(104) ASOS 일 최심적설(ddMes) > 0 인 날 = 실제로 눈이 쌓인 날."""
    s = {}
    for f in glob.glob(os.path.join(HERE, "asos_snow_chunks", "104_*.json")):
        for r in json.load(open(f, encoding="utf-8")):
            v = r.get("ddMes")
            s[r["tm"]] = float(v) if v not in ("", None) else 0.0
    return pd.Series(s)

def run():
    d = load_uvi()
    g = d[(d.station_id == "105") & d.uvi_max.notna() & d.month.isin([12, 1, 2])].copy()
    out = {"n_winter_days": int(len(g)), "years": sorted(g.year.unique().tolist()),
           "uvi_describe": g.uvi_max.describe().round(3).to_dict()}
    base_high = kma_round(g.uvi_max) >= 6
    rows = []
    for name, r, a in SCEN:
        m = M(r, a); adj = kma_round(g.uvi_max * m)
        hi = adj >= 6
        k = int(hi.sum()); ci = stats.binomtest(k, len(g)).proportion_ci(method="wilson")
        rows.append({"scenario": name, "M": round(m, 3), "moderate_plus": int((adj >= 3).sum()), "high_plus": k,
                     "pct": round(100 * k / len(g), 2), "ci95_pct": [round(100 * ci.low, 2), round(100 * ci.high, 2)],
                     "very_high_plus": int((adj >= 8).sum()), "mcnemar": mcnemar_exact(np.asarray(base_high), np.asarray(hi)),
                     "by_month_pct": (pd.Series(np.asarray(hi), index=g.month.values).groupby(level=0).mean() * 100).round(1).to_dict()})
    out["scenarios"] = rows
    # 임계 배율: '높음'이 되려면 원래 지수가 얼마 이상이어야 하나
    out["needed_raw_uvi_for_high"] = {n: round(5.5 / M(r, a), 2) for n, r, a in SCEN}
    out["raw_uvi_quantiles"] = g.uvi_max.quantile([.5, .75, .9, .95, .99]).round(2).to_dict()
    # 배율 곡선 (어느 배율부터 '높음' 일수가 생기는지)
    curve = []
    for m in np.round(np.arange(1.0, 2.31, 0.05), 2):
        curve.append((float(m), int((kma_round(g.uvi_max * m) >= 6).sum())))
    out["M_curve"] = curve
    out["M_first_high"] = next(m for m, k in curve if k > 0)
    # 반사율 민감도: 오래된 눈·젖은 눈 등 반사율이 낮은 경우
    sens = []
    for r in (0.3, 0.5, 0.6, 0.8, 0.9):
        for a in (0, 1000):
            hi = kma_round(g.uvi_max * M(r, a)) >= 6
            sens.append({"reflect": r, "alt": a, "M": round(M(r, a), 3), "high_plus": int(hi.sum()), "pct": round(100 * hi.mean(), 2)})
    out["reflect_sensitivity"] = sens
    # 실제 적설일 시나리오 (북강릉 ASOS)
    sd = snow_days(); g["snow"] = g.date.dt.strftime("%Y-%m-%d").map(sd)
    have = g[g.snow.notna()]
    out["snow_data_days"] = int(len(have)); out["snow_days"] = int((have.snow > 0).sum())
    real = []
    for name, r, a in SCEN[1:]:
        m = np.where(have.snow > 0, M(r, a), M(0, a))     # 눈 쌓인 날만 반사 적용, 고도는 모든 날
        hi = kma_round(have.uvi_max * m) >= 6
        hs = kma_round(have.uvi_max[have.snow > 0] * M(r, a)) >= 6
        real.append({"scenario": name, "high_plus_all": int(hi.sum()), "pct_all": round(100 * hi.mean(), 2),
                     "high_plus_among_snow_days": int(hs.sum()), "pct_among_snow_days": round(100 * hs.mean(), 2) if len(hs) else None})
    out["real_snow"] = real
    out["snow_day_uvi"] = have[have.snow > 0].uvi_max.describe().round(2).to_dict()
    out["nosnow_day_uvi"] = have[have.snow == 0].uvi_max.describe().round(2).to_dict()
    mw = stats.mannwhitneyu(have[have.snow > 0].uvi_max, have[have.snow == 0].uvi_max)
    out["snow_vs_nosnow_mwu_p"] = mw.pvalue
    # 연도별(겨울 단위) 일관성: 눈+1,000m
    gw = g.assign(sy=np.where(g.month == 12, g.year + 1, g.year))
    hi = kma_round(gw.uvi_max * M(0.8, 1000)) >= 6
    out["by_winter_snow1000"] = gw.assign(h=hi).groupby("sy").agg(days=("h", "size"), high=("h", "sum")).astype(int).to_dict("index")
    # 다른 관측소로 일반화: 15곳 모두 눈(평지)·눈+1,000m
    allst = []
    for stn, x in d[d.uvi_max.notna() & d.month.isin([12, 1, 2])].groupby("station_id"):
        allst.append({"station": NAME[stn], "days": len(x), "base": int((kma_round(x.uvi_max) >= 6).sum()),
                      "snow": int((kma_round(x.uvi_max * 1.8) >= 6).sum()),
                      "snow1000": int((kma_round(x.uvi_max * M(.8, 1000)) >= 6).sum())})
    out["all_stations"] = allst
    return out

if __name__ == "__main__":
    o = run()
    json.dump(o, open(os.path.join(HERE, "h3_results.json"), "w"), ensure_ascii=False, indent=1, default=lambda x: x.item() if hasattr(x, "item") else str(x))
    for k, v in o.items():
        print(k, json.dumps(v, ensure_ascii=False, default=lambda x: x.item() if hasattr(x, "item") else str(x)))
