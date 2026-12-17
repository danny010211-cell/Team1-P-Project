# 새 H4: 20~50대 일광화상(L55) 진료인원은 여성이 남성보다 많다
# 입력: dz_L55_age.json (배포 사이트 /api/disease/agerate?code=L55, 2025년 심평원 성·연령별 진료인원)
import json, os
from scipy import stats
HERE = os.path.dirname(os.path.abspath(__file__))
j = json.load(open(os.path.join(HERE, "dz_L55_age.json"), encoding="utf-8"))
print(f"{j['name']}({j['code']}) {j['year']}년")
print("연령대 | 남 | 여 | 합계 | 여성 비율 | 95% CI | 이항검정 p (여>남, 단측)")
rows = []
for g in j["groups"]:
    m, f = g["m"], g["f"]; n = m + f
    bt = stats.binomtest(f, n, 0.5, alternative="greater")
    ci = bt.proportion_ci(0.95)
    p2 = stats.binomtest(f, n, 0.5).pvalue
    rows.append((g, m, f, n, bt.pvalue, p2))
    print(f"{g['label']} | {m:,} | {f:,} | {n:,} | {100*f/n:.1f}% | {100*ci.low:.1f}~{100*ci.high:.1f}% | "
          f"단측 p={bt.pvalue:.2e} (양측 p={p2:.2e})")
core = [r for r in rows if 20 <= r[0]["lo"] <= 50]
M = sum(r[1] for r in core); F = sum(r[2] for r in core)
bt = stats.binomtest(F, M + F, 0.5, alternative="greater")
print(f"20~50대 합계: 남 {M:,}, 여 {F:,}, 여성 비율 {100*F/(M+F):.1f}%, 단측 p={bt.pvalue:.2e}")
# 연령대에 따라 성비가 달라지는지 (성별 × 연령대 카이제곱)
tab = [[r[1], r[2]] for r in rows]
chi, p, dof, _ = stats.chi2_contingency(tab)
print(f"성별×연령대 카이제곱: χ²={chi:.1f}, df={dof}, p={p:.2e}")
# 다중비교(4개 연령대) Bonferroni: 0.05/4
print("Bonferroni 기준 p<0.0125:", all(r[4] < 0.0125 for r in core))
