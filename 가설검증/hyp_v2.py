# 수정 가설 H1~H4 재검정 (2026-12-16)
# 실행: python hyp_v2.py [h1|h2|h3|h4 ...]  (인자 없으면 전부)
import io, json, math, os, runpy, statistics as st, sys
from collections import defaultdict
import numpy as np
from scipy import stats

HERE = os.path.dirname(os.path.abspath(__file__))
_o = sys.stdout; sys.stdout = io.StringIO()
G = runpy.run_path(os.path.join(HERE, "analyze.py"))   # 일최대 UVI(daily), 지점 좌표(coords) 재사용
sys.stdout = _o
daily, coords, NAMES, season, SEASONS = G["daily"], G["coords"], G["NAMES"], G["season"], G["SEASONS"]
OUT = []
def p(*a):
    s = " ".join(str(x) for x in a); print(s); OUT.append(s)
which = set(sys.argv[1:]) or {"h1", "h2", "h3", "h4"}

# ======================================================== H1
if "h1" in which:
    p("=== H1. 연평균 일최대 UVI의 관측소 간 차이: 위도 vs 일조시간·운량 ===")
    cache = json.load(open(os.path.join(HERE, "asos_cache.json"), encoding="utf-8"))
    YEARS = range(2019, 2026)
    rows = []
    for sid in [13, 105, 108, 112, 115, 131, 132, 133, 138, 143, 146, 152, 156, 159, 165]:
        uv = [v for (s, d), v in daily.items() if s == sid and d.year in YEARS]
        recs = [v for k, v in cache.items() if k.startswith(f"{sid}:") and "error" not in v]
        sun = [r["sunshineHours"] for r in recs if r.get("sunshineHours") is not None]
        rate = [r["sunshineHours"] / r["possibleSunshine"] for r in recs
                if r.get("sunshineHours") is not None and r.get("possibleSunshine")]
        cld = [r["cloudAvg"] for r in recs if r.get("cloudAvg") is not None]
        sub = {r.get("substitute") for r in recs if r.get("substitute")}
        rows.append(dict(sid=sid, name=NAMES[sid], lat=coords[sid][0], uv=st.mean(uv), sun=st.mean(sun),
                         rate=st.mean(rate) * 100, cloud=st.mean(cld), n=len(recs), sub=",".join(sub)))
    p("관측소 | 위도 | 연평균 일최대 UVI | 일조시간(h/일) | 일조율(%) | 평균 운량(/10) | 표본일 | 대체 ASOS")
    for r in sorted(rows, key=lambda r: r["lat"]):
        p(f"{r['name']} | {r['lat']:.2f} | {r['uv']:.2f} | {r['sun']:.2f} | {r['rate']:.1f} | {r['cloud']:.2f} | {r['n']} | {r['sub'] or '-'}")
    y = np.array([r["uv"] for r in rows])
    def ols(cols):
        X = np.column_stack([np.ones(len(y))] + [np.array([r[c] for r in rows]) for c in cols])
        b, *_ = np.linalg.lstsq(X, y, rcond=None)
        res = y - X @ b; sse = res @ res; sst = ((y - y.mean()) ** 2).sum()
        df = len(y) - X.shape[1]
        se = np.sqrt(np.diag(sse / df * np.linalg.inv(X.T @ X))); t = b / se
        pv = 2 * stats.t.sf(np.abs(t), df)
        return dict(b=b, p=pv, r2=1 - sse / sst, sse=sse, df=df, k=X.shape[1],
                    adj=1 - (sse / df) / (sst / (len(y) - 1)))
    for c in ("lat", "sun", "rate", "cloud"):
        r_, pr = stats.pearsonr([r[c] for r in rows], y)
        p(f"단순상관 UVI ~ {c}: r={r_:.3f} (p={pr:.4f}), R²={r_**2:.3f}")
    for label, extra in (("일조시간+운량", ["sun", "cloud"]), ("일조율+운량", ["rate", "cloud"])):
        m1, m2, m3 = ols(["lat"]), ols(["lat"] + extra), ols(extra)
        F = ((m1["sse"] - m2["sse"]) / (m2["k"] - m1["k"])) / (m2["sse"] / m2["df"])
        pF = stats.f.sf(F, m2["k"] - m1["k"], m2["df"])
        p(f"[{label}] 모형1(위도) R²={m1['r2']:.3f} | 모형2(위도+{label}) R²={m2['r2']:.3f} (조정 {m2['adj']:.3f}) | "
          f"ΔR²={m2['r2']-m1['r2']:.3f}, F({m2['k']-m1['k']},{m2['df']})={F:.2f}, p={pF:.4f}")
        p(f"   모형2 계수: 위도 {m2['b'][1]:.3f}(p={m2['p'][1]:.3f}), {extra[0]} {m2['b'][2]:.3f}(p={m2['p'][2]:.3f}), "
          f"운량 {m2['b'][3]:.3f}(p={m2['p'][3]:.3f})")
        p(f"   비교: 위도만 R²={m1['r2']:.3f} vs {label}만 R²={m3['r2']:.3f}")
        # 표준화 계수
        z = lambda v: (v - v.mean()) / v.std(ddof=1)
        Xs = np.column_stack([z(np.array([r[c] for r in rows])) for c in ["lat"] + extra])
        bs, *_ = np.linalg.lstsq(np.column_stack([np.ones(len(y)), Xs]), z(y), rcond=None)
        p(f"   표준화 계수 β: 위도 {bs[1]:.3f}, {extra[0]} {bs[2]:.3f}, 운량 {bs[3]:.3f}")

# ======================================================== H2
if "h2" in which:
    p("\n=== H2. 평년 대비 이상 높은 날(z ≥ 1.5) 비율의 계절 차이 (등급 조건 없음) ===")
    by_sid = defaultdict(dict)
    for (s, d), v in daily.items(): by_sid[s][d] = v
    cnt = {s: [0, 0, 0] for s in SEASONS}   # 전체, z≥1.5, z≥1.5 & 차이≥1
    grp = defaultdict(lambda: [0, 0])       # (지점, 연도, 계절) → [판정일, 이상일]
    for s, dd in by_sid.items():
        by_doy = defaultdict(list)
        for d, v in dd.items(): by_doy[d.timetuple().tm_yday].append((d.year, v))
        for d, v in dd.items():
            doy = d.timetuple().tm_yday; ref = []
            for k in range(-15, 16):
                ref += [u for (yy, u) in by_doy.get((doy - 1 + k) % 366 + 1, []) if yy != d.year]
            if len(ref) < 60: continue
            mu, sd = st.mean(ref), st.pstdev(ref)
            if sd < 0.3: continue
            z = (v - mu) / sd; c = cnt[season(d.month)]
            c[0] += 1
            gk = (s, d.year if d.month != 12 else d.year + 1, season(d.month))
            grp[gk][0] += 1
            if z >= 1.5: c[1] += 1; grp[gk][1] += 1
            if z >= 1.5 and v - mu >= 1.0: c[2] += 1
    p("계절 | 판정 가능 지점·일 | 이상 높은 날(z≥1.5) | 비율")
    for s in SEASONS:
        c = cnt[s]; p(f"{s} | {c[0]:,} | {c[1]:,} | {100*c[1]/c[0]:.2f}%")
    tab = np.array([[cnt[s][1], cnt[s][0] - cnt[s][1]] for s in SEASONS])
    chi, pc, dof, exp = stats.chi2_contingency(tab)
    V = math.sqrt(chi / tab.sum())
    p(f"카이제곱: χ²={chi:.2f}, df={dof}, p={pc:.4g}, Cramér's V={V:.3f}")
    p("표준화 잔차(이상일 칸): " + ", ".join(f"{s}={(tab[i,0]-exp[i,0])/math.sqrt(exp[i,0]):+.1f}" for i, s in enumerate(SEASONS)))
    tab2 = np.array([[cnt[s][2], cnt[s][0] - cnt[s][2]] for s in SEASONS])
    chi2b, p2b, _, _ = stats.chi2_contingency(tab2)
    p("민감도(z≥1.5 & 평년보다 지수 1 이상): " + ", ".join(f"{s} {100*cnt[s][2]/cnt[s][0]:.2f}%" for s in SEASONS)
      + f" → χ²={chi2b:.1f}, p={p2b:.4g}")
    # 자기상관 보정 민감도: 지점·연도·계절 단위로 묶어 비율의 계절 차이 (Kruskal-Wallis)
    # 자기상관 보정 민감도: (지점·연도·계절) 묶음별 이상일 비율을 단위로 계절 비교
    rates = {s: [100 * b / a for (sid, yr, se), (a, b) in grp.items() if se == s and a >= 60] for s in SEASONS}
    H, pk = stats.kruskal(*[rates[s] for s in SEASONS])
    p("묶음 단위(지점·연도·계절, 60일 이상) 이상일 비율 중앙값: " +
      ", ".join(f"{s} {np.median(rates[s]):.2f}% (n={len(rates[s])})" for s in SEASONS) +
      f" → Kruskal-Wallis H={H:.2f}, p={pk:.4g}")

# ======================================================== H3
if "h3" in which:
    p("\n=== H3. 겨울 적설·산간 환경 WHO 보정 전후 '높음' 이상 일수 (강릉, 겨울) ===")
    w = [(d, v) for (s, d), v in daily.items() if s == 105 and season(d.month) == "겨울(12~2월)"]
    p(f"강릉 겨울 {len(w)}일, 보정 전 '높음' 이상 {sum(round(v) >= 6 for _, v in w)}일")
    p("반사율 | 고도 | 배율 | '높음' 이상 일수(비율) | 증가 일수(전→후 높음) | 반대 | McNemar 단측 p")
    for refl in (0.3, 0.5, 0.8):
        for alt in (0, 772, 1000, 1708):
            m = (1 + refl) * (1 + alt / 1000 * 0.1)
            b = sum(1 for _, v in w if round(v) < 6 and round(v * m) >= 6)
            c = sum(1 for _, v in w if round(v) >= 6 and round(v * m) < 6)
            hi = sum(1 for _, v in w if round(v * m) >= 6)
            pv = stats.binomtest(b, b + c, 0.5, alternative="greater").pvalue if b + c else float("nan")
            p(f"{int(refl*100)}% | {alt}m | ×{m:.2f} | {hi} ({100*hi/len(w):.1f}%) | {b} | {c} | {pv:.3g}")
    m = 1.8 * 1.1
    p("월별(새 눈 80% + 1,000m): " + ", ".join(
        f"{mm}월 {sum(1 for d, v in w if d.month == mm and round(v*m) >= 6)}/{sum(1 for d, _ in w if d.month == mm)}" for mm in (12, 1, 2)))

# ======================================================== H4
if "h4" in which:
    p("\n=== H4. 20~50대 일광화상(L55) 진료인원의 성별 ===")
    j = json.load(open(os.path.join(HERE, "dz_L55_age.json"), encoding="utf-8"))
    for g in j["groups"]:
        if not 20 <= g["lo"] <= 50: continue
        n = g["m"] + g["f"]; bt = stats.binomtest(g["f"], n, 0.5, alternative="greater")
        ci = stats.binomtest(g["f"], n, 0.5).proportion_ci(0.95)
        p(f"{g['label']}: 남 {g['m']:,}, 여 {g['f']:,}, 여성 {100*g['f']/n:.1f}% (95% CI {100*ci.low:.1f}~{100*ci.high:.1f}), 단측 p={bt.pvalue:.2e}")
    M = sum(g["m"] for g in j["groups"] if 20 <= g["lo"] <= 50); F = sum(g["f"] for g in j["groups"] if 20 <= g["lo"] <= 50)
    p(f"20~50대 합계: 남 {M:,}, 여 {F:,}, 여성 {100*F/(M+F):.1f}%, 단측 p={stats.binomtest(F, M+F, 0.5, alternative='greater').pvalue:.2e}")

with open(os.path.join(HERE, "results_v2_" + "_".join(sorted(which)) + ".txt"), "w", encoding="utf-8") as f:
    f.write("\n".join(OUT))
