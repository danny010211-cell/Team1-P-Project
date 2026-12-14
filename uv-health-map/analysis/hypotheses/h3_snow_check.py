"""H3 보강: 공식 자외선지수(강릉 105, 해발 27m)에 적설의 영향이 나타나는지 확인.
적설일 = 북강릉(104) ASOS 일 최심적설 > 0. 같은 달(연·월 고정효과)·같은 일조율 조건에서 비교(HC3 강건 표준오차)."""
import json
from common import *
import statsmodels.formula.api as smf
from h3 import snow_days

def run():
    d = load_uvi()
    g = d[(d.station_id == "105") & d.uvi_max.notna() & d.month.isin([12, 1, 2]) & (d.uvi_max <= 15)].copy()
    g["snow_cm"] = g.date.dt.strftime("%Y-%m-%d").map(snow_days()); g["snow"] = (g.snow_cm > 0).astype(int)
    a = pd.read_csv(os.path.join(os.path.dirname(HERE), "data", "asos_daily.csv"), dtype={"uv_station": str})
    a = a[a.uv_station == "105"].assign(date=lambda t: pd.to_datetime(t.date))
    g = g.merge(a[["date", "sun_ratio", "cloud"]], on="date", how="left").dropna(subset=["sun_ratio", "snow_cm"])
    g["ym"] = g.year.astype(str) + "-" + g.month.astype(str)
    out = {"n": int(len(g)), "snow_days": int(g.snow.sum()), "heights_max3": sorted(heights()[s] for s in PAPER15)[-3:]}
    for name, f, data in [("month_only", "uvi_max ~ snow + C(ym)", g),
                          ("month_sun", "uvi_max ~ snow + sun_ratio + C(ym)", g),
                          ("clear_only", "uvi_max ~ snow + C(ym)", g[g.sun_ratio >= 80])]:
        r = smf.ols(f, data=data).fit(cov_type="HC3")
        out[name] = {"n": int(len(data)), "snow_coef": float(r.params["snow"]),
                     "ci95": list(map(float, r.conf_int().loc["snow"])), "p": float(r.pvalues["snow"])}
    return out

if __name__ == "__main__":
    o = run(); json.dump(o, open(os.path.join(HERE, "h3_snow_check_results.json"), "w"), ensure_ascii=False, indent=1)
    print(json.dumps(o, ensure_ascii=False, indent=1))
