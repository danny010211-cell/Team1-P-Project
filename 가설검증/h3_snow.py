# H3 보강: 실제 적설일만으로 다시 계산
# 강릉(105) 겨울 일최대 UVI 중, 최대 보정(×2.11)으로 '높음'(6)에 닿을 수 있는 날(UVI ≥ 2.6)만 골라
# 그날 강릉(105)·대관령(100) ASOS 적설(snowDepth)을 배포 사이트 /api/obs/weather 로 조회
import json, os, sys, time, runpy, io, urllib.request, urllib.parse
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "h3_snow_cache.json")
_out = sys.stdout; sys.stdout = io.StringIO()
g = runpy.run_path(os.path.join(HERE, "analyze.py"))
sys.stdout = _out
daily, season = g["daily"], g["season"]
winter = sorted((d, v) for (s, d), v in daily.items() if s == 105 and season(d.month) == "겨울(12~2월)")
cand = [(d, v) for d, v in winter if v >= 2.6]
print(f"겨울 {len(winter)}일 중 후보(UVI≥2.6) {len(cand)}일")
cache = json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}
def snow(stn, d):
    k = f"{stn}:{d}"
    if k in cache: return cache[k]
    url = f"https://team1-p-project.onrender.com/api/obs/weather?station={stn}&date={d}"
    for _ in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                j = json.loads(r.read().decode("utf-8"))
            cache[k] = {"snow": j.get("snowDepth"), "name": j.get("stationName"), "sub": j.get("substitute")}
            return cache[k]
        except Exception as e:
            err = str(e); time.sleep(2)
    cache[k] = {"error": err}; return cache[k]
for i, (d, v) in enumerate(cand):
    for stn in ("105", "100"):
        snow(stn, d.isoformat())
    if i % 20 == 0:
        json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False); print(i, d, flush=True)
    time.sleep(0.2)
json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
print("done")
