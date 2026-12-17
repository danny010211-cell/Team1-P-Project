# 자외선 건강지도 가설 H1~H4 검증
# 입력: data/raw/api/kma_uv_obs/snapshots/*.jsonl (기상청 API허브 자외선 관측, 매일 10~14시 정시)
#       가설검증/dz_L55.json, dz_L57.json (배포 사이트 /api/disease/area 응답, 2025년)
# 실행: python 가설검증/analyze.py  (프로젝트 루트에서)
import json, glob, os, math, statistics as st
from collections import defaultdict
from datetime import date, timedelta
import numpy as np
from scipy import stats

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HERE = os.path.dirname(os.path.abspath(__file__))
OBS = os.path.join(ROOT, "data", "raw", "api", "kma_uv_obs")
OUT = []
def p(*a):
    s = " ".join(str(x) for x in a); print(s); OUT.append(s)

# ---------------- 지점 정보 (위도·경도·고도)
NAMES = {13: "고산(제주)", 104: "북강릉", 105: "강릉", 108: "서울", 112: "인천", 115: "울릉도", 131: "청주",
         132: "안면도", 133: "대전", 138: "포항", 143: "대구", 146: "전주", 152: "울산", 156: "광주",
         159: "부산", 165: "목포"}
coords = {}
for fn in ("stations_UV.txt", "stations_SFC.txt"):
    with open(os.path.join(OBS, fn), encoding="cp949", errors="replace") as f:
        for line in f:
            if line.startswith("#"): continue
            t = line.split()
            if len(t) < 4 or not t[0].isdigit(): continue
            sid = int(t[0])
            if sid in NAMES and sid not in coords:
                # UV: id lon lat ht ... / SFC: id lon lat stn_sp ht ...
                ht = float(t[3]) if fn == "stations_UV.txt" else float(t[4])
                coords[sid] = (float(t[2]), float(t[1]), ht)

# ---------------- 일최대 자외선지수(10~14시 정시 관측 중 최대)
hourly = defaultdict(dict)   # (sid, date) -> {hour: uvi}
for path in sorted(glob.glob(os.path.join(OBS, "snapshots", "*.jsonl"))):
    with open(path, encoding="utf-8") as f:
        for line in f:
            rec = json.loads(line)
            if rec.get("status") != 200: continue
            for row in rec["body"].splitlines():
                if row.startswith("#") or not row.strip(): continue
                t = row.split()
                if len(t) < 7: continue
                tm, sid, uvi = t[0], int(t[1]), float(t[5])
                if uvi < 0 or uvi > 20: continue
                d = date(int(tm[:4]), int(tm[4:6]), int(tm[6:8]))
                hourly[(sid, d)][int(tm[8:10])] = uvi
daily = {k: max(v.values()) for k, v in hourly.items() if len(v) >= 3}   # 5회 중 3회 이상 관측된 날만
p(f"일최대 자외선지수: {len(daily):,}개 지점·일, 지점 {len({k[0] for k in daily})}곳, "
  f"{min(k[1] for k in daily)} ~ {max(k[1] for k in daily)}")

def season(m):
    return "봄(3~5월)" if m in (3, 4, 5) else "여름(6~8월)" if m in (6, 7, 8) else "가을(9~11월)" if m in (9, 10, 11) else "겨울(12~2월)"
SEASONS = ["봄(3~5월)", "여름(6~8월)", "가을(9~11월)", "겨울(12~2월)"]
def level(u):
    u = round(u)
    return "낮음" if u <= 2 else "보통" if u <= 5 else "높음" if u <= 7 else "매우높음" if u <= 10 else "위험"

# ---------------- 연평균 일최대 UVI (관측일이 그해의 80% 이상인 해만)
def annual_mean(sid, years):
    vals = []
    for y in years:
        xs = [v for (s, d), v in daily.items() if s == sid and d.year == y]
        ndays = 366 if y % 4 == 0 else 365
        if len(xs) >= 0.8 * ndays: vals.append(st.mean(xs))
    return (st.mean(vals), len(vals)) if vals else (None, 0)

YEARS = range(2019, 2026)   # 15개 지점이 모두 관측된 공통 기간 (2016~2018은 일부 지점만 있음)
ann = {}
for sid in sorted(NAMES):
    m, n = annual_mean(sid, YEARS)
    if m is not None: ann[sid] = (m, n)

# =============================== H1
p("\n=== H1. 위도와 연평균 일최대 자외선지수 ===")
p("지점 | 위도 | 고도(m) | 연평균 일최대 UVI | 사용 연수")
for sid in sorted(ann, key=lambda s: coords[s][0]):
    p(f"{NAMES[sid]} | {coords[sid][0]:.2f} | {coords[sid][2]:.0f} | {ann[sid][0]:.2f} | {ann[sid][1]}")
def h1(sids, label):
    lat = np.array([coords[s][0] for s in sids]); uv = np.array([ann[s][0] for s in sids])
    r, pr = stats.pearsonr(lat, uv); rho, ps = stats.spearmanr(lat, uv)
    lr = stats.linregress(lat, uv)
    p(f"[{label}] n={len(sids)}  Pearson r={r:.3f} (p={pr:.4f})  Spearman ρ={rho:.3f} (p={ps:.4f})  "
      f"회귀: UVI = {lr.intercept:.2f} + ({lr.slope:.3f})×위도, R²={lr.rvalue**2:.3f}, 기울기 p={lr.pvalue:.4f}")
    return r, pr, lr
h1(list(ann), "전체 지점")
h1([s for s in ann if s not in (13, 115, 132)], "섬·해안 관측소(고산·울릉도·안면도) 제외")
# 다중회귀: 위도 + 고도
sids = list(ann)
X = np.column_stack([np.ones(len(sids)), [coords[s][0] for s in sids], [coords[s][2] / 100 for s in sids]])
y = np.array([ann[s][0] for s in sids])
b, *_ = np.linalg.lstsq(X, y, rcond=None)
res = y - X @ b; dfree = len(y) - 3; s2 = res @ res / dfree
se = np.sqrt(np.diag(s2 * np.linalg.inv(X.T @ X))); tv = b / se; pv = 2 * stats.t.sf(np.abs(tv), dfree)
p(f"[위도+고도 다중회귀] 위도 계수={b[1]:.3f} (p={pv[1]:.4f}), 고도(100m당) 계수={b[2]:.3f} (p={pv[2]:.4f}), "
  f"R²={1 - res @ res / ((y - y.mean()) @ (y - y.mean())):.3f}")
# 계절별
p("계절별 위도 상관 (지점별 해당 계절 평균, 2019~2025):")
for sea in SEASONS:
    xs, ys = [], []
    for s in ann:
        v = [u for (ss, d), u in daily.items() if ss == s and d.year in YEARS and season(d.month) == sea]
        if v: xs.append(coords[s][0]); ys.append(st.mean(v))
    r, pr = stats.pearsonr(xs, ys)
    p(f"  {sea}: r={r:.3f} (p={pr:.4f}), n={len(xs)}")

# =============================== H2
p("\n=== H2. '보통 이하'인데 평년보다 크게 높은 날(z≥1.5)의 계절 분포 ===")
# 평년: 같은 지점, 다른 연도, 같은 날짜 ±15일의 일최대 UVI → 평균·표준편차 (해당 연도는 제외: leave-one-year-out)
by_sid = defaultdict(dict)
for (s, d), v in daily.items(): by_sid[s][d] = v
cnt = {sea: {"all": 0, "low": 0, "event": 0, "event1": 0} for sea in SEASONS}
for s, dd in by_sid.items():
    years = sorted({d.year for d in dd})
    # 날짜를 연중일(doy)로 묶어 빠르게 조회
    by_doy = defaultdict(list)
    for d, v in dd.items(): by_doy[d.timetuple().tm_yday].append((d.year, v))
    for d, v in dd.items():
        doy = d.timetuple().tm_yday
        ref = []
        for k in range(-15, 16):
            dk = (doy - 1 + k) % 366 + 1
            ref += [u for (yy, u) in by_doy.get(dk, []) if yy != d.year]
        if len(ref) < 60 or len({1}) == 0: continue
        mu, sd = st.mean(ref), st.pstdev(ref)
        if sd < 0.3: continue
        z = (v - mu) / sd
        sea = season(d.month)
        cnt[sea]["all"] += 1
        if round(v) <= 5:
            cnt[sea]["low"] += 1
            if z >= 1.5: cnt[sea]["event"] += 1
            if z >= 1.5 and v - mu >= 1.0: cnt[sea]["event1"] += 1
p("계절 | 판정 가능 지점·일 | 그중 보통 이하 | 이상일(보통 이하 & z≥1.5) | 전체 대비 % | 보통 이하 중 %")
for sea in SEASONS:
    c = cnt[sea]
    p(f"{sea} | {c['all']:,} | {c['low']:,} | {c['event']:,} | {100*c['event']/c['all']:.2f}% | {100*c['event']/max(c['low'],1):.2f}%")
tab = np.array([[cnt[s]["event"], cnt[s]["all"] - cnt[s]["event"]] for s in SEASONS])
chi, pc, dof, exp = stats.chi2_contingency(tab)
n = tab.sum(); V = math.sqrt(chi / n / (min(tab.shape) - 1))
p(f"카이제곱(계절 4 × 이상일 여부, 분모=전체 일): χ²={chi:.1f}, df={dof}, p={pc:.2e}, Cramér's V={V:.3f}")
tab2 = np.array([[cnt[s]["event"], cnt[s]["low"] - cnt[s]["event"]] for s in SEASONS])
chi2b, pc2, dof2, _ = stats.chi2_contingency(tab2)
p(f"카이제곱(분모=보통 이하인 날): χ²={chi2b:.1f}, df={dof2}, p={pc2:.2e}")
sp = cnt[SEASONS[0]]; rest = {k: sum(cnt[s][k] for s in SEASONS[1:]) for k in ("all", "event")}
t22 = np.array([[sp["event"], sp["all"] - sp["event"]], [rest["event"], rest["all"] - rest["event"]]])
chi22, p22, _, _ = stats.chi2_contingency(t22)
orr = (t22[0, 0] * t22[1, 1]) / (t22[0, 1] * t22[1, 0])
p(f"사후비교 봄 vs 나머지 계절: χ²={chi22:.1f}, p={p22:.2e}, 오즈비={orr:.2f}")
p("표준화 잔차(관측-기대)/√기대, 이상일 칸: " + ", ".join(
    f"{s}={(tab[i,0]-exp[i,0])/math.sqrt(exp[i,0]):+.1f}" for i, s in enumerate(SEASONS)))
p("민감도: 평년보다 지수 1 이상 높은 날만 (z≥1.5 & 차이≥1.0) — 겨울은 표준편차가 작아 z가 쉽게 커지는 점 보정")
for sea in SEASONS:
    c = cnt[sea]; p(f"  {sea}: {c['event1']:,}일 ({100*c['event1']/c['all']:.2f}%)")
t3 = np.array([[cnt[s]["event1"], cnt[s]["all"] - cnt[s]["event1"]] for s in SEASONS])
chi3, pc3, _, exp3 = stats.chi2_contingency(t3)
p(f"  카이제곱: χ²={chi3:.1f}, p={pc3:.2e}; 표준화 잔차: " + ", ".join(
    f"{s}={(t3[i,0]-exp3[i,0])/math.sqrt(exp3[i,0]):+.1f}" for i, s in enumerate(SEASONS)))

# =============================== H3
p("\n=== H3. 겨울 강원 지역에 눈 반사·고도 보정을 적용하면 '높음' 이상인 날 ===")
F_SNOW, F_ALT = 0.8, 0.1   # 사이트 ②와 같은 값: 눈 +80%, 1,000m당 +10%
winter = [(d, v) for (s, d), v in daily.items() if s == 105 and season(d.month) == "겨울(12~2월)"]
p(f"강릉(105) 겨울 관측일 {len(winter):,}일, 일최대 UVI 평균 {st.mean(v for _, v in winter):.2f}, 최대 {max(v for _, v in winter):.1f}")
scen = [("보정 없음(기상청 값)", 0, False), ("눈만(평지)", 0, True), ("눈 + 대관령 772m", 772, True),
        ("눈 + 스키장 1,000m", 1000, True), ("눈 + 설악산 대청봉 1,708m", 1708, True)]
base_hi = None
p("시나리오 | 배율 | 보통(3) 이상 일수 | 높음(6) 이상 일수 | 높음 이상 비율")
for name, alt, snow in scen:
    mult = (1 + (F_SNOW if snow else 0)) * (1 + alt / 1000 * F_ALT)
    hi = sum(1 for _, v in winter if round(v * mult) >= 6)
    mid = sum(1 for _, v in winter if round(v * mult) >= 3)
    if base_hi is None: base_hi = hi
    p(f"{name} | ×{mult:.2f} | {mid:,} | {hi:,} | {100*hi/len(winter):.1f}%")
# 월별 (눈+1,000m)
p("월별 '높음 이상' 비율 (보정 없음 → 눈+1,000m):")
for m in (12, 1, 2):
    vs = [v for d, v in winter if d.month == m]
    a = sum(1 for v in vs if round(v) >= 6); b2 = sum(1 for v in vs if round(v * 1.8 * 1.1) >= 6)
    p(f"  {m}월: {a}/{len(vs)} → {b2}/{len(vs)} ({100*b2/len(vs):.1f}%)")
# 짝지은 비교 (McNemar): 보정 전 높음 아님 → 보정 후 높음
b_ = sum(1 for _, v in winter if round(v) < 6 and round(v * 1.98) >= 6)
c_ = sum(1 for _, v in winter if round(v) >= 6 and round(v * 1.98) < 6)
mc = stats.binomtest(b_, b_ + c_, 0.5).pvalue if b_ + c_ else float("nan")
p(f"McNemar(보정 없음 vs 눈+1,000m): 낮음→높음 전환 {b_}일, 반대 {c_}일, p={mc:.2e}")

# =============================== H4
p("\n=== H4. 시도 연평균 자외선과 인구 10만 명당 L55·L57 진료인원 (Spearman) ===")
SIDO = {108: "서울", 159: "부산", 143: "대구", 112: "인천", 156: "광주", 133: "대전", 152: "울산",
        131: "충북", 132: "충남", 146: "전북", 165: "전남", 138: "경북", 13: "제주", 105: "강원"}
def norm(nm):
    for k in ("서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"):
        if k in nm: return k
    return nm
dz = {}
for code in ("L55", "L57"):
    with open(os.path.join(HERE, f"dz_{code}.json"), encoding="utf-8-sig") as f:
        j = json.load(f)
    dz[code] = {norm(r["name"]): r for r in j["regions"]}
    p(f"{code} {j['name']} {j['year']}년, 인구: {j.get('popSource')}")
uv2025 = {}
for sid in SIDO:
    m, n = annual_mean(sid, [2025]); uv2025[sid] = m
p("시도(관측소) | 2025 연평균 UVI | 7년 평균 UVI(2019~2025) | L55 10만명당 | L57 10만명당")
for sid, nm in sorted(SIDO.items(), key=lambda x: -(ann.get(x[0], (0,))[0] or 0)):
    p(f"{nm}({NAMES[sid]}) | {uv2025[sid] if uv2025[sid] is None else round(uv2025[sid],2)} | "
      f"{ann[sid][0]:.2f} | {dz['L55'][nm]['per100k']} | {dz['L57'][nm]['per100k']}")
for code in ("L55", "L57"):
    for lab, src in (("2025년 UVI", uv2025), ("7년 평균 UVI(2019~2025)", {s: ann[s][0] for s in SIDO})):
        ks = [s for s in SIDO if src.get(s) is not None]
        rho, ps = stats.spearmanr([src[s] for s in ks], [dz[code][SIDO[s]]["per100k"] for s in ks])
        p(f"{code} vs {lab}: Spearman ρ={rho:.3f}, p={ps:.4f}, n={len(ks)}")
# 서울 제외 민감도 (의료 접근성 극단값)
for code in ("L55", "L57"):
    ks = [s for s in SIDO if s != 108]
    rho, ps = stats.spearmanr([ann[s][0] for s in ks], [dz[code][SIDO[s]]["per100k"] for s in ks])
    p(f"{code} vs 7년 평균 UVI(2019~2025) (서울 제외): ρ={rho:.3f}, p={ps:.4f}, n={len(ks)}")

with open(os.path.join(HERE, "results.txt"), "w", encoding="utf-8") as f:
    f.write("\n".join(OUT))
