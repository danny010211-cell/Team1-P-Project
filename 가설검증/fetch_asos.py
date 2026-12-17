# 가설 1용: 관측소별 일조시간·운량 (2019~2025, 7일 간격 표본)
# 배포 사이트 /api/obs/weather (기상청 ASOS 일자료) 사용. 결과: asos_cache.json
import json, os, time, urllib.request
from datetime import date, timedelta
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "asos_cache.json")
STATIONS = [13, 105, 108, 112, 115, 131, 132, 133, 138, 143, 146, 152, 156, 159, 165]
days = []
d = date(2019, 1, 1)
while d <= date(2025, 12, 31):
    days.append(d); d += timedelta(days=7)
cache = json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}
todo = [(s, d.isoformat()) for s in STATIONS for d in days if f"{s}:{d.isoformat()}" not in cache]
print(f"표본일 {len(days)}일 × {len(STATIONS)}곳, 남은 요청 {len(todo)}", flush=True)
def get(job):
    s, d = job
    url = f"https://team1-p-project.onrender.com/api/obs/weather?station={s}&date={d}"
    for i in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                j = json.loads(r.read().decode("utf-8"))
            return job, {k: j.get(k) for k in ("sunshineHours", "possibleSunshine", "cloudAvg", "stationName", "substitute")}
        except Exception as e:
            err = str(e); time.sleep(2 + i * 3)
    return job, {"error": err}
done = 0
with ThreadPoolExecutor(max_workers=6) as ex:
    for (s, d), v in ex.map(get, todo):
        cache[f"{s}:{d}"] = v; done += 1
        if done % 300 == 0:
            json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False); print(done, flush=True)
json.dump(cache, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
print("done", sum("error" in v for v in cache.values()), "errors")
