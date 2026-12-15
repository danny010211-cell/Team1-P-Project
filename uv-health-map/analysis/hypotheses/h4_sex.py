"""H4(성별): 20~50대 일광화상(L55) 진료인원은 여성이 남성보다 많다.

자료
  - 심평원 질병정보서비스 getDissByGenderAgeStats1 (L55, 10세 단위, 성별, 2022~2025년, 외래·입원 전체 medTp=1)
    (2021년은 행안부 API에 12월 인구가 없어 제외)
  - 행안부 주민등록인구 (각 연도 12월, 전국 성·10세 연령별)
검정
  1) 진료인원 수: 20~59세 여성 vs 남성 (이항검정, p0 = 0.5, 단측)
  2) 인구 대비: 여성/남성 진료율비(RR)와 95% CI. 조건부 이항검정(p0 = 여성 인구 비율, 단측)
  3) 일관성: 연도(4) × 연령대(4) = 16칸 중 여성이 많은 칸 수
  4) 대조: 0~19세, 60세 이상의 성비 (20~50대에만 나타나는 양상인지)
  5) 의료 이용 강도: 진료인원 1명당 내원일수(여성 vs 남성)
입력 자료(인증키 없음)는 h4_sex_inputs.json에 저장하고, 있으면 다시 받지 않는다.
"""
import json, os, sys
from common import *
from scipy import stats

INPUTS = os.path.join(HERE, "h4_sex_inputs.json")
YEARS = [2022, 2023, 2024, 2025]
MAIN = [20, 30, 40, 50]


def fetch_inputs():
    if os.path.exists(INPUTS):
        return json.load(open(INPUTS, encoding="utf-8"))
    import server
    out = {"disease": {}, "population": {}}
    for y in YEARS:
        p = {"pageNo": 1, "numOfRows": 100, "year": y, "sickCd": "L55", "sickType": server.DISEASES["L55"]["sickType"],
             "medTp": 1, "_type": "json", "ageType": "AGE_10"}
        items = server.items_of(server.call_api(server.DISEASE_URL + "/getDissByGenderAgeStats1", p))
        out["disease"][str(y)] = [{"age": server.age_low(i["age"]), "sex": "f" if i["sex"] == "여" else "m",
                                   "patients": int(i["ptntCnt"]), "visits": int(i.get("vstDdcnt") or 0)} for i in items]
        _, _, data = server.get_json(server.POP_URL, {"admmCd": "1100000000", "srchFrYm": f"{y}12", "srchToYm": f"{y}12",
                                                     "lv": "1", "regSeCd": "1", "type": "JSON", "numOfRows": 30, "pageNo": 1})
        resp = data.get("Response") or data.get("response") or {}
        its = (resp.get("items") or {}).get("item") or []
        its = its if isinstance(its, list) else [its]
        out["population"][str(y)] = {
            "m": {str(a): sum(int(it.get(f"male{a}AgeNmprCnt") or 0) for it in its) for a in range(0, 110, 10)},
            "f": {str(a): sum(int(it.get(f"feml{a}AgeNmprCnt") or 0) for it in its) for a in range(0, 110, 10)},
            "n_sido": len(its)}
    json.dump(out, open(INPUTS, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return out


def g80(a):
    return min(a // 10 * 10, 80)


def cells(inp, y):
    """연령대(0~80+) × 성별 진료인원·내원일수·인구."""
    c = {a: {"m": 0, "f": 0, "vm": 0, "vf": 0, "pm": 0, "pf": 0} for a in range(0, 90, 10)}
    for r in inp["disease"][str(y)]:
        a = g80(r["age"]); c[a][r["sex"]] += r["patients"]; c[a]["v" + r["sex"]] += r["visits"]
    for s in ("m", "f"):
        for a, n in inp["population"][str(y)][s].items():
            c[g80(int(a))]["p" + s] += n
    return c


def compare(c, ages):
    f = sum(c[a]["f"] for a in ages); m = sum(c[a]["m"] for a in ages)
    pf = sum(c[a]["pf"] for a in ages); pm = sum(c[a]["pm"] for a in ages)
    vf = sum(c[a]["vf"] for a in ages); vm = sum(c[a]["vm"] for a in ages)
    rf, rm = f / pf * 1e5, m / pm * 1e5
    rr = rf / rm
    se = (1 / f + 1 / m) ** 0.5
    share = pf / (pf + pm)
    return {"female": f, "male": m, "female_share": round(f / (f + m), 4), "count_ratio": round(f / m, 3),
            "p_count_binom_1s": float(stats.binomtest(f, f + m, 0.5, alternative="greater").pvalue),
            "rate_f": round(rf, 1), "rate_m": round(rm, 1), "rr": round(rr, 3),
            "rr_ci95": [round(rr * np.exp(-1.96 * se), 3), round(rr * np.exp(1.96 * se), 3)],
            "pop_female_share": round(share, 4),
            "p_rate_cond_binom_1s": float(stats.binomtest(f, f + m, share, alternative="greater").pvalue),
            "visits_per_patient_f": round(vf / f, 2), "visits_per_patient_m": round(vm / m, 2)}


def main():
    inp = fetch_inputs()
    out = {"years": YEARS, "by_year": {}, "cells": [], "controls": {}}
    for y in YEARS:
        c = cells(inp, y)
        out["by_year"][y] = compare(c, MAIN)
        out["controls"][y] = {"age0_19": compare(c, [0, 10]), "age60plus": compare(c, [60, 70, 80])}
        for a in MAIN:
            r = compare(c, [a])
            out["cells"].append({"year": y, "age": a, "female": r["female"], "male": r["male"],
                                 "rate_f": r["rate_f"], "rate_m": r["rate_m"], "rr": r["rr"], "rr_ci95": r["rr_ci95"]})
    # 5년 합계
    tot = {a: {k: sum(cells(inp, y)[a][k] for y in YEARS) for k in ("m", "f", "vm", "vf", "pm", "pf")} for a in range(0, 90, 10)}
    out["pooled_4y"] = compare(tot, MAIN)
    out["pooled_4y_by_age"] = {a: compare(tot, [a]) for a in MAIN}
    out["pooled_4y_controls"] = {"age0_19": compare(tot, [0, 10]), "age60plus": compare(tot, [60, 70, 80])}
    out["main_2025"] = out["by_year"][2025]
    out["main_2025_by_age"] = {a: compare(cells(inp, 2025), [a]) for a in MAIN}
    out["consistency"] = {"cells": len(out["cells"]),
                          "female_more_count": sum(x["female"] > x["male"] for x in out["cells"]),
                          "female_higher_rate": sum(x["rr"] > 1 for x in out["cells"]),
                          "rr_ci_above_1": sum(x["rr_ci95"][0] > 1 for x in out["cells"])}
    out["pop_n_sido"] = {y: inp["population"][str(y)]["n_sido"] for y in YEARS}
    json.dump(out, open(os.path.join(HERE, "h4_sex_results.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1, default=float)

    m = out["main_2025"]
    print("2025 20~59세:", m)
    for a, r in out["main_2025_by_age"].items():
        print(f"  {a}대 F {r['female']} M {r['male']}  rate {r['rate_f']} vs {r['rate_m']}  RR {r['rr']} {r['rr_ci95']}")
    for y in YEARS:
        r = out["by_year"][y]; c0 = out["controls"][y]["age0_19"]; c6 = out["controls"][y]["age60plus"]
        print(y, f"F {r['female']} M {r['male']} RR {r['rr']} {r['rr_ci95']} | 0-19 RR {c0['rr']} | 60+ RR {c6['rr']} | 내원 {r['visits_per_patient_f']} vs {r['visits_per_patient_m']}")
    print("4년 합계:", out["pooled_4y"])
    print("일관성:", out["consistency"], "시도 수:", out["pop_n_sido"])


if __name__ == "__main__":
    main()
