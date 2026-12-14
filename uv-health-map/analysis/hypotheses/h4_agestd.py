"""H4 보강: 연령표준화(간접법) 진료율로 시도별 자외선 수준과 L55·L57 진료의 관계를 다시 검정.

심평원 질병정보서비스는 시도별 진료인원(연령 구분 없음)과 전국 연령대별 진료인원만 제공한다.
따라서 시도별 연령대별 진료인원이 필요한 직접법 대신 간접법을 쓴다.
  기대 진료인원(시도) = Σ 전국 연령대별 진료율 × 시도 연령대별 인구(행안부 주민등록, 2025.12)
  표준화비 SR = 실제 진료인원 / 기대 진료인원   (1보다 크면 연령 구조를 감안해도 전국보다 많음)
  간접 연령표준화 진료율 = SR × 전국 조진료율
입력 자료(인증키 없음)는 agestd_inputs.json에 저장하고, 있으면 다시 받지 않는다.
"""
import json, os, sys
from common import *
from scipy import stats
from h4 import sido_uvi, block, disease

INPUTS = os.path.join(HERE, "agestd_inputs.json")
GROUPS = list(range(0, 90, 10))   # 0,10,...,80(80세 이상)


def fetch_inputs():
    if os.path.exists(INPUTS):
        return json.load(open(INPUTS, encoding="utf-8"))
    import server
    out = {"diseases": {}}
    for code in ("L55", "L57"):
        r = server.disease_age_rate(code)
        out["diseases"][code] = {"year": r["year"], "groups": {str(g["lo"]): g["patients"] for g in r["groups"]}}
    year = out["diseases"]["L55"]["year"]
    p = server.population(year)
    out["pop_ym"] = p["ym"]
    names = {r["areaNo"][:2]: r["name"] for r in server.REGIONS}
    out["population"] = {names[k]: {"total": v["total"], "ages": {str(a): n for a, n in v["ages"].items()}}
                         for k, v in p["regions"].items() if k in names}
    json.dump(out, open(INPUTS, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return out


def grouped(ages):
    ages = {int(a): n for a, n in ages.items()}
    return {g: (sum(n for a, n in ages.items() if a >= 80) if g == 80 else ages.get(g, 0)) for g in GROUPS}


def byar_ci(obs, exp):
    """표준화비 95% 신뢰구간(정확 포아송)."""
    lo = stats.chi2.ppf(0.025, 2 * obs) / 2 if obs > 0 else 0.0
    hi = stats.chi2.ppf(0.975, 2 * (obs + 1)) / 2
    return lo / exp, hi / exp


def nb_offset(u, obs, exp, drop=None):
    import warnings; warnings.filterwarnings("ignore")
    import statsmodels.api as sm
    keys = [k for k in sorted(set(u) & set(obs)) if k != drop]
    X = sm.add_constant(np.array([u[k] for k in keys]))
    y = np.array([obs[k] for k in keys]); off = np.log([exp[k] for k in keys])
    m = sm.NegativeBinomial(y, X, offset=off).fit(disp=0)
    ci = np.exp(m.conf_int()[1])
    return {"drop": drop, "n": len(keys), "rate_ratio_per_1uvi": float(np.exp(m.params[1])),
            "ci95": [float(ci[0]), float(ci[1])], "p": float(m.pvalues[1])}


def run():
    inp = fetch_inputs()
    pop = {k: grouped(v["ages"]) for k, v in inp["population"].items()}
    nat_pop = {g: sum(p[g] for p in pop.values()) for g in GROUPS}
    old_share = {k: (p[60] + p[70] + p[80]) / sum(p.values()) * 100 for k, p in pop.items()}
    d = load_uvi(); d = d[d.uvi_max.isna() | (d.uvi_max <= 15)]   # 품질 관리: 15 초과 제외(표 1과 같음)
    u = sido_uvi(d)
    out = {"sido_uvi": {k: round(v, 2) for k, v in u.items()}, "pop_ym": inp["pop_ym"], "old_share_60plus": {k: round(v, 1) for k, v in old_share.items()}}
    for code in ("L55", "L57"):
        dz = inp["diseases"][code]
        nat_cnt = {int(g): n for g, n in dz["groups"].items()}
        nat_rate = {g: nat_cnt[g] / nat_pop[g] for g in GROUPS}
        _, crude, cnt = disease(code)
        obs = {k: cnt[k][0] for k in cnt if k in pop}
        exp = {k: sum(nat_rate[g] * pop[k][g] for g in GROUPS) for k in obs}
        crude_nat = sum(nat_cnt.values()) / sum(nat_pop.values()) * 100000
        sr = {k: obs[k] / exp[k] for k in obs}
        asr = {k: sr[k] * crude_nat for k in obs}
        table = []
        for k in sorted(obs, key=lambda t: -asr[t]):
            lo, hi = byar_ci(obs[k], exp[k])
            table.append({"sido": k, "patients": obs[k], "expected": round(exp[k], 1), "crude": crude[k],
                          "asr": round(asr[k], 1), "sr": round(sr[k], 2), "sr_ci95": [round(lo, 2), round(hi, 2)],
                          "old60": round(old_share[k], 1), "in_h4": k in u})
        rate_vs_old = stats.spearmanr([crude[k] for k in obs], [old_share[k] for k in obs])
        asr_vs_old = stats.spearmanr([asr[k] for k in obs], [old_share[k] for k in obs])
        out[code] = {"year": dz["year"], "national_age_rates_per100k": {g: round(nat_rate[g] * 1e5, 1) for g in GROUPS},
                     "national_crude": round(crude_nat, 1), "table": table,
                     "crude_vs_old60": {"rho": rate_vs_old[0], "p": rate_vs_old[1]},
                     "asr_vs_old60": {"rho": asr_vs_old[0], "p": asr_vs_old[1]},
                     "main_crude": block(u, crude, "조진료율(기존)"),
                     "main_asr": block(u, asr, "연령표준화 진료율"),
                     "asr_no_seoul": block({k: v for k, v in u.items() if k != "서울"}, asr, "서울 제외"),
                     "asr_no_jeju": block({k: v for k, v in u.items() if k != "제주"}, asr, "제주 제외"),
                     "nb_expected_offset": nb_offset(u, obs, exp),
                     "nb_expected_offset_no_jeju": nb_offset(u, obs, exp, drop="제주")}
    return out


if __name__ == "__main__":
    o = run()
    js = lambda x: x.item() if hasattr(x, "item") else str(x)
    json.dump(o, open(os.path.join(HERE, "h4_agestd_results.json"), "w"), ensure_ascii=False, indent=1, default=js)
    print("pop", o["pop_ym"], o["old_share_60plus"])
    for code in ("L55", "L57"):
        c = o[code]
        print(code, c["year"], "national crude", c["national_crude"], c["national_age_rates_per100k"])
        for r in c["table"]:
            print("  ", r)
        print("  crude~old60", c["crude_vs_old60"], " asr~old60", c["asr_vs_old60"])
        for k in ("main_crude", "main_asr", "asr_no_seoul", "asr_no_jeju"):
            b = c[k]
            print(f"  {k}: n={b['n']} rho={b['spearman']:.3f} p={b['p']:.3f} perm2={b['perm_p_two']:.3f} boot={np.round(b['boot_ci95'], 2)} loo={b['loo_range']}")
        print("  NB", c["nb_expected_offset"]); print("  NB-jeju", c["nb_expected_offset_no_jeju"])
