"""
자외선 건강지도 - 로컬 서버
- static/ 폴더의 웹페이지를 제공
- 공공데이터포털 API를 서버에서 대신 호출(프록시)해 인증키를 브라우저에 노출하지 않고, CORS 문제를 피함
- 자외선 이상 탐지: 기상청 API허브 실제 관측 자료(2016~)로 같은 관측소의 과거 같은 시기(±15일)와 비교 (uv_obs.py)

실행:  python server.py   →  http://localhost:8000
인증키: config.local.json 의 "serviceKey" 또는 환경변수 DATA_GO_KR_KEY
         기상청 API허브(자외선 관측) 키는 config.local.json 의 "kmaKey" 또는 환경변수 KMA_APIHUB_KEY
"""
import json
import math
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import uv_obs
from anomaly import record_history

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
KST = timezone(timedelta(hours=9))
PORT = int(os.environ.get("PORT", "8000"))
# Render 등 클라우드에서는 외부 접속을 받아야 하므로 0.0.0.0, 내 컴퓨터에서는 127.0.0.1
HOST = os.environ.get("HOST", "0.0.0.0" if os.environ.get("RENDER") else "127.0.0.1")


def load_key(env_name="DATA_GO_KR_KEY", json_name="serviceKey"):
    # 이름 앞뒤 공백 등 입력 실수를 허용 (예: "DATA_GO_KR_KEY ")
    for name, value in os.environ.items():
        if name.strip() == env_name and value.strip():
            return value.strip().strip('"').strip("'").strip()
    path = os.path.join(ROOT, "config.local.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            v = json.load(f).get(json_name, "")
            if v:
                return v
    # 팀 저장소 방식: 이 폴더 또는 상위 폴더의 .env 파일 (DATA_GO_KR_KEY=..., KMA_APIHUB_KEY=...)
    for env_path in (os.path.join(ROOT, ".env"), os.path.join(os.path.dirname(ROOT), ".env")):
        if os.path.exists(env_path):
            with open(env_path, encoding="utf-8-sig") as f:
                for line in f:
                    k, _, v = line.partition("=")
                    if k.strip() == env_name and v.strip():
                        return v.strip().strip('"').strip("'")
    return ""


SERVICE_KEY = load_key()
KMA_KEY = load_key("KMA_APIHUB_KEY", "kmaKey")

# 17개 시도: 생활기상지수 지역코드(areaNo), 대표 지점 좌표, 기상청 격자(nx, ny), 심평원 지역명(lcName), 인구(만 명, 약 2024년 말 주민등록인구)
# kma: 2026년 광주·전남 통합(전남광주통합특별시) 이후 기상청은 옛 코드(29·46)에 자료를 주지 않고 새 코드 1200000000으로만 제공.
#      질병통계·인구는 2025년 기준 광주·전남이 따로 있으므로 areaNo는 옛 코드를 유지하고, 자외선지수만 kma 코드로 조회.
REGIONS = [
    {"areaNo": "1100000000", "name": "서울", "full": "서울특별시", "lat": 37.5665, "lon": 126.9780, "hira": "서울", "pop": 935},
    {"areaNo": "2600000000", "name": "부산", "full": "부산광역시", "lat": 35.1796, "lon": 129.0756, "hira": "부산", "pop": 327},
    {"areaNo": "2700000000", "name": "대구", "full": "대구광역시", "lat": 35.8714, "lon": 128.6014, "hira": "대구", "pop": 236},
    {"areaNo": "2800000000", "name": "인천", "full": "인천광역시", "lat": 37.4563, "lon": 126.7052, "hira": "인천", "pop": 302},
    {"areaNo": "2900000000", "name": "광주", "full": "광주광역시", "lat": 35.1595, "lon": 126.8526, "hira": "광주", "pop": 141, "kma": "1200000000"},
    {"areaNo": "3000000000", "name": "대전", "full": "대전광역시", "lat": 36.3504, "lon": 127.3845, "hira": "대전", "pop": 144},
    {"areaNo": "3100000000", "name": "울산", "full": "울산광역시", "lat": 35.5384, "lon": 129.3114, "hira": "울산", "pop": 110},
    {"areaNo": "3611000000", "name": "세종", "full": "세종특별자치시", "lat": 36.4800, "lon": 127.2890, "hira": "세종", "pop": 39},
    {"areaNo": "4100000000", "name": "경기", "full": "경기도", "lat": 37.2636, "lon": 127.0286, "hira": "경기", "pop": 1369},
    {"areaNo": "5100000000", "name": "강원", "full": "강원특별자치도", "lat": 37.8813, "lon": 127.7298, "hira": "강원", "pop": 151},
    {"areaNo": "4300000000", "name": "충북", "full": "충청북도", "lat": 36.6424, "lon": 127.4890, "hira": "충북", "pop": 159},
    {"areaNo": "4400000000", "name": "충남", "full": "충청남도", "lat": 36.6588, "lon": 126.6728, "hira": "충남", "pop": 213},
    {"areaNo": "5200000000", "name": "전북", "full": "전북특별자치도", "lat": 35.8242, "lon": 127.1480, "hira": "전북", "pop": 173},
    {"areaNo": "4600000000", "name": "전남", "full": "전라남도", "lat": 34.8161, "lon": 126.4629, "hira": "전남", "pop": 179, "kma": "1200000000"},
    {"areaNo": "4700000000", "name": "경북", "full": "경상북도", "lat": 36.5684, "lon": 128.7294, "hira": "경북", "pop": 254},
    {"areaNo": "4800000000", "name": "경남", "full": "경상남도", "lat": 35.2383, "lon": 128.6925, "hira": "경남", "pop": 322},
    {"areaNo": "5000000000", "name": "제주", "full": "제주특별자치도", "lat": 33.4996, "lon": 126.5312, "hira": "제주", "pop": 67},
]
REGION_BY_AREA = {r["areaNo"]: r for r in REGIONS}

# 자외선 관련 질환 (심평원 상병코드)
DISEASES = {
    "L55": {"name": "일광화상", "sickType": "1"},
    "L57": {"name": "만성 자외선 노출에 의한 피부변화", "sickType": "1"},
    "C43": {"name": "피부의 악성 흑색종", "sickType": "1"},
    "C44": {"name": "기타 피부암(기저·편평세포암 등)", "sickType": "1"},
    "H25": {"name": "노년백내장", "sickType": "1"},
    "H110": {"name": "군날개(익상편)", "sickType": "2"},
}

# 실제 관측 자료 (data/uv_obs_daily.csv, tools/build_obs_daily.py 로 생성)
OBS_STATIONS = uv_obs.load_stations()
OBS = uv_obs.ObsStore.from_csv(stations=OBS_STATIONS) if os.path.exists(uv_obs.DAILY_CSV) else uv_obs.ObsStore(stations=OBS_STATIONS)
OBS_LOCK = threading.Lock()

# ---------------------------------------------------------------- 공통 유틸
_cache = {}
_cache_lock = threading.Lock()


def cached(key, ttl, fn):
    now = time.time()
    with _cache_lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]
    value = fn()
    with _cache_lock:
        _cache[key] = (now, value)
    return value


def get_json(url, params, timeout=40, tries=2):
    """공공데이터포털 호출 → (원문, JSON). 일시 오류가 잦아 재시도."""
    q = urllib.parse.urlencode({"serviceKey": SERVICE_KEY, **params})
    req = urllib.request.Request(f"{url}?{q}", headers={"User-Agent": "uv-health-map/1.0"})
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                text = resp.read().decode("utf-8")
            if "SERVICE_KEY_IS_NOT_REGISTERED" in text:
                raise ApiError("NOT_REGISTERED", NOT_REGISTERED_MSG)
            return req, text, json.loads(text)
        except TimeoutError:
            raise ApiError("TIMEOUT", "기관 서버 응답 시간 초과")
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                raise ApiError("NOT_REGISTERED", NOT_REGISTERED_MSG)
            if attempt == tries - 1:
                raise
            time.sleep(0.8)
        except (OSError, ValueError):
            if attempt == tries - 1:
                raise
            time.sleep(0.8)


NOT_REGISTERED_MSG = "이 기능의 공공데이터 API가 아직 인증키에 연결되지 않았습니다(활용신청 승인 대기). 승인 후 약 1시간 뒤부터 사용할 수 있습니다"


def call_api(url, params, timeout=40, tries=2):
    req, text, data = get_json(url, params, timeout, tries)
    if str(data.get("response", {}).get("header", {}).get("resultCode")) == "99" and "pool" in text:
        time.sleep(0.8)
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except TimeoutError:
            raise ApiError("TIMEOUT", "기관 서버 응답 시간 초과")
    header = data.get("response", {}).get("header", {})
    code = str(header.get("resultCode", ""))
    if code not in ("00", "0"):
        raise ApiError(code, header.get("resultMsg", ""))
    return data["response"].get("body", {})


class ApiError(Exception):
    def __init__(self, code, msg):
        super().__init__(f"{code}: {msg}")
        self.code = code


def items_of(body):
    items = body.get("items") or {}
    if isinstance(items, str):
        return []
    item = items.get("item", [])
    return item if isinstance(item, list) else [item]


def now_kst():
    return datetime.now(KST)


# ---------------------------------------------------------------- 기상청: 생활기상지수(자외선지수) V5
UV_URL = "https://apis.data.go.kr/1360000/LivingWthrIdxServiceV5/getUVIdxV5"


def uv_issue_candidates():
    """자외선지수는 06시, 18시 하루 2회 발표. 최신 발표시각부터 차례로 시도."""
    n = now_kst()
    cands = []
    for back in range(0, 3):
        day = (n - timedelta(days=back))
        for hh in (18, 6):
            t = day.replace(hour=hh, minute=0, second=0, microsecond=0)
            if t + timedelta(minutes=20) <= n:
                cands.append(t)
    return cands[:3]


def fetch_uv(area_no):
    def load():
        last_err = None
        for issued in uv_issue_candidates():
            try:
                body = call_api(UV_URL, {"pageNo": 1, "numOfRows": 10, "dataType": "JSON",
                                         "areaNo": area_no, "time": issued.strftime("%Y%m%d%H")})
            except ApiError as e:
                last_err = e
                continue
            items = items_of(body)
            if not items:
                continue
            return parse_uv(items[0], issued)
        raise last_err or ApiError("99", "자외선지수 자료 없음")

    return cached(f"uv:{area_no}", 1800, load)


def parse_uv(item, issued):
    slots = []
    for k, v in item.items():
        if k.startswith("h") and k[1:].isdigit() and v not in ("", None):
            t = issued + timedelta(hours=int(k[1:]))
            slots.append({"time": t.strftime("%Y-%m-%dT%H:00"), "uvi": int(float(v))})
    slots.sort(key=lambda s: s["time"])
    today = now_kst().strftime("%Y-%m-%d")
    tomorrow = (now_kst() + timedelta(days=1)).strftime("%Y-%m-%d")

    def day_max(d):
        vals = [s["uvi"] for s in slots if s["time"].startswith(d)]
        return max(vals) if vals else None

    return {
        "issued": issued.strftime("%Y-%m-%dT%H:00"),
        "slots": slots,
        "todayMax": day_max(today),
        "tomorrowMax": day_max(tomorrow),
    }


def uv_level(uvi):
    if uvi is None:
        return None
    if uvi >= 11:
        return "위험"
    if uvi >= 8:
        return "매우높음"
    if uvi >= 6:
        return "높음"
    if uvi >= 3:
        return "보통"
    return "낮음"


def region_summary(region):
    """해당 시도 자료가 없으면(기상청 결측) 가장 가까운 시도의 자료로 대체하고 그 사실을 표시."""
    order = sorted(REGIONS, key=lambda r: (r["lat"] - region["lat"]) ** 2 + (r["lon"] - region["lon"]) ** 2)
    last = None
    for src in order[:4]:
        try:
            uv = fetch_uv(src.get("kma", src["areaNo"]))
        except ApiError as e:
            last = e
            continue
        out = _summary(region, uv)
        if src.get("kma"):
            out["kmaRegion"] = "전남광주통합특별시"
        if src is not region:
            out["fallbackFrom"] = src["name"]
        else:
            record_history(os.path.join(ROOT, "data", "uv_history.csv"), region["areaNo"],
                           out["targetDay"], out["absolute"]["uvi"], uv["issued"])
        return out
    raise last


def _summary(region, uv):
    target_day = now_kst().strftime("%Y-%m-%d")
    value = uv["todayMax"]
    # 늦은 시각이라 오늘 자료가 끝났으면 내일 기준으로 표시
    if value is None:
        target_day = (now_kst() + timedelta(days=1)).strftime("%Y-%m-%d")
        value = uv["tomorrowMax"]
    anomaly = forecast_anomaly(region, target_day, value)
    return {
        "region": region,
        "uv": uv,
        "targetDay": target_day,
        "absolute": {"uvi": value, "level": uv_level(value)},
        "anomaly": anomaly,
    }


# ---------------------------------------------------------------- 평년 대비: 예보 자외선지수 vs 관측 자외선지수(과거 같은 시기)
ANO_KEY = {"high": "very_high", "low": "very_low", "normal": "normal"}


def forecast_anomaly(region, day, uvi):
    """오늘(또는 내일) 예보 일최대 자외선지수를 그 지역 관측소의 과거 연도 ±15일 관측 자외선지수와 비교."""
    if uvi is None:
        return None
    station, note = uv_obs.REGION_STATION.get(region["areaNo"], (None, None))
    if not station:
        return None
    r = OBS.detect(station, "UVI", day, value=uvi)
    final = r["final_result"]
    if final == "discordant":
        key = "high" if (r["z_score"] or 0) > 0 else "low"
    else:
        key = ANO_KEY.get(final)
    out = {
        "key": key,  # 지도 색 (판정 보류면 None)
        "final": final,
        "label": uv_obs.FINAL_LABELS[final],
        "z": None if r["z_score"] is None else round(r["z_score"], 2),
        "zResult": r["z_score_result"],
        "iqrResult": r["iqr_result"],
        "diff": None if r["historical_mean"] is None else round(uvi - r["historical_mean"], 1),
        "percentile": r.get("percentile"),
        "normal": None if r["historical_mean"] is None else {
            "mean": round(r["historical_mean"], 2), "sd": round(r["historical_std"], 2),
            "q1": round(r["historical_q1"], 2), "q3": round(r["historical_q3"], 2),
            "lower": round(r["iqr_lower_bound"], 2), "upper": round(r["iqr_upper_bound"], 2),
            "p10": round(r["p10"], 1), "p50": round(r["p50"], 1), "p90": round(r["p90"], 1),
            "n": r["sample_count"], "years": r["historical_year_count"]},
        "window": r["baseline_window_days"],
        "period": r["baseline_period"],
        "reason": r["undetermined_reason"],
        "station": {"id": station, "name": r["station_name"], "note": note},
        "source": "kma_apihub_obs",
    }
    return out


# ---------------------------------------------------------------- 기상청 API허브: 자외선 관측 (최근 날짜 실시간 보충)
KMA_UV_URL = "https://apihub.kma.go.kr/api/typ01/url/kma_sfctm_uv.php"
LIVE_MAX_DAYS = 14  # 저장된 자료 이후 최근 며칠까지 서버가 직접 받아 판정할지


def fetch_kma_snapshot(tm):
    """한 시각(YYYYMMDDHHMI)의 전 지점 자외선 관측. 응답은 EUC-KR 텍스트."""
    def load():
        q = urllib.parse.urlencode({"tm": tm, "stn": 0, "authKey": KMA_KEY})
        req = urllib.request.Request(f"{KMA_UV_URL}?{q}", headers={"User-Agent": "uv-health-map/1.0"})
        last = None
        for _ in range(2):
            try:
                with urllib.request.urlopen(req, timeout=20) as resp:
                    text = resp.read().decode("euc-kr", errors="replace")
                uv_obs.parse_snapshot(text)  # 형식 확인
                return {"tm": tm, "body": text}
            except urllib.error.HTTPError as e:
                if e.code in (401, 403):
                    raise ApiError("KMA_KEY", "기상청 API허브 인증키가 유효하지 않습니다")
                last = e
            except (OSError, ValueError) as e:
                last = e
            time.sleep(1.0)
        raise ApiError("KMA_OBS", f"기상청 자외선 관측 자료를 받지 못했습니다 ({last})")

    return cached(f"kmauv:{tm}", 86400 * 30, load)


_live_fail = {}  # 날짜 → (실패 시각, 메시지): 기관 서버가 느릴 때 같은 날짜를 10분간 다시 기다리지 않음
LIVE_RETRY_SEC = 600


def ensure_obs_day(iso):
    """저장된 자료에 없는 최근 날짜면 10~14시 정각 관측을 받아 보충. 아직 14시 관측 전이면 아무것도 하지 않음."""
    if not KMA_KEY:
        return
    fail = _live_fail.get(iso)
    if fail and time.time() - fail[0] < LIVE_RETRY_SEC:
        raise ApiError("KMA_OBS", f"{fail[1]} — 잠시 후 다시 시도해 주세요")
    last = OBS.last_date()
    now = now_kst()
    today = now.strftime("%Y-%m-%d")
    if last and iso <= last:
        return
    if iso > today or (iso == today and now.hour < 15):
        return
    if last and (datetime.fromisoformat(iso) - datetime.fromisoformat(last)).days > LIVE_MAX_DAYS:
        return
    with OBS_LOCK:
        if (OBS.rows.get(("108", "UVI", iso)) or {}).get("quality_flag") == "ok":
            return
        ymd = iso.replace("-", "")
        def one(tm):
            try:
                return fetch_kma_snapshot(tm)
            except ApiError as e:
                return e

        with ThreadPoolExecutor(max_workers=3) as ex:  # 수집 때 오류 없이 검증된 동시 3개
            got = list(ex.map(one, [f"{ymd}{h:02d}00" for h in uv_obs.SAMPLE_HOURS]))
        snaps = [g for g in got if not isinstance(g, ApiError)]
        # 하루 값 규칙(5개 시각 중 유효 4개 이상)을 채울 수 있을 때만 반영. 못 받은 시각은 결측과 같게 취급.
        if len(snaps) < uv_obs.MIN_VALID_SNAPSHOTS:
            err = next(g for g in got if isinstance(g, ApiError))
            msg = f"10~14시 5개 시각 중 {len(snaps)}개만 받음, " + str(err).split(": ", 1)[-1]
            _live_fail[iso] = (time.time(), msg)
            raise ApiError("KMA_OBS", msg)
        _live_fail.pop(iso, None)
        names = {k: v["name"] for k, v in OBS_STATIONS.items()}
        OBS.add_rows(uv_obs.daily_rows(snaps, names, now.isoformat()))


def obs_meta():
    stations = []
    for sid in sorted({s for (s, _v) in OBS.series}, key=int):
        info = OBS_STATIONS.get(sid, {})
        dates = {v: (OBS.series[(sid, v)][1][0], OBS.series[(sid, v)][1][-1]) for v in uv_obs.VARIABLES if (sid, v) in OBS.series and OBS.series[(sid, v)][1]}
        stations.append({"id": sid, "name": OBS.station_name(sid), "lat": info.get("lat"), "lon": info.get("lon"), "dates": dates})
    return {"stations": stations, "variables": uv_obs.VARIABLES, "rules": uv_obs.RULES,
            "lastDate": OBS.last_date(), "liveEnabled": bool(KMA_KEY),
            "regionStation": {k: {"station": v[0], "note": v[1]} for k, v in uv_obs.REGION_STATION.items()}}


def obs_anomaly(station, variable, iso):
    if variable not in uv_obs.VARIABLES:
        raise ApiError("400", "변수는 UV-A, UV-B, UVI 중 하나입니다")
    try:
        datetime.strptime(iso, "%Y-%m-%d")
    except ValueError:
        raise ApiError("400", "날짜 형식은 YYYY-MM-DD 입니다")
    live_note = None
    try:
        ensure_obs_day(iso)
    except ApiError as e:
        live_note = "최근 관측 보충 실패: " + str(e).split(": ", 1)[-1]
    r = OBS.detect(station, variable, iso)
    r.pop("baseline_dates", None)
    r["liveNote"] = live_note
    return r


# ---------------------------------------------------------------- 기상청: 단기예보 (적설·강수·하늘상태)
VILAGE_URL = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst"


def latlon_to_grid(lat, lon):
    """기상청 단기예보 격자 변환 (Lambert Conformal Conic)."""
    RE, GRID, SLAT1, SLAT2, OLON, OLAT, XO, YO = 6371.00877, 5.0, 30.0, 60.0, 126.0, 38.0, 43, 136
    D = math.pi / 180.0
    re = RE / GRID
    slat1, slat2, olon, olat = SLAT1 * D, SLAT2 * D, OLON * D, OLAT * D
    sn = math.log(math.cos(slat1) / math.cos(slat2)) / math.log(
        math.tan(math.pi * 0.25 + slat2 * 0.5) / math.tan(math.pi * 0.25 + slat1 * 0.5))
    sf = math.tan(math.pi * 0.25 + slat1 * 0.5) ** sn * math.cos(slat1) / sn
    ro = re * sf / math.tan(math.pi * 0.25 + olat * 0.5) ** sn
    ra = re * sf / math.tan(math.pi * 0.25 + lat * D * 0.5) ** sn
    theta = lon * D - olon
    if theta > math.pi:
        theta -= 2 * math.pi
    if theta < -math.pi:
        theta += 2 * math.pi
    theta *= sn
    return int(ra * math.sin(theta) + XO + 0.5), int(ro - ra * math.cos(theta) + YO + 0.5)


def vilage_base(n):
    """단기예보 발표시각(02,05,...,23시, 발표 후 약 10분 뒤 제공) 중 가장 최근."""
    t = n - timedelta(minutes=15)
    hours = [2, 5, 8, 11, 14, 17, 20, 23]
    cands = [h for h in hours if h <= t.hour]
    if cands:
        return t.strftime("%Y%m%d"), f"{cands[-1]:02d}00"
    y = t - timedelta(days=1)
    return y.strftime("%Y%m%d"), "2300"


def parse_snow(v):
    if not v or "없음" in v:
        return 0.0
    if "미만" in v:
        return 0.5
    try:
        return float(v.replace("cm", "").replace("이상", "").strip())
    except ValueError:
        return 0.0


def fetch_weather(lat, lon):
    nx, ny = latlon_to_grid(lat, lon)

    def load():
        n = now_kst()
        base_date, base_time = vilage_base(n)
        body = call_api(VILAGE_URL, {"pageNo": 1, "numOfRows": 1000, "dataType": "JSON",
                                     "base_date": base_date, "base_time": base_time, "nx": nx, "ny": ny})
        items = items_of(body)
        # 어제 02시 발표분: 어제~오늘 새벽의 적설 예보를 포함 → '적설 이후' 판단에 사용
        y = (n - timedelta(days=1)).strftime("%Y%m%d")
        try:
            past = items_of(call_api(VILAGE_URL, {"pageNo": 1, "numOfRows": 1000, "dataType": "JSON",
                                                  "base_date": y, "base_time": "0200", "nx": nx, "ny": ny}))
        except Exception:
            past = []
        return summarize_weather(items, past, base_date + base_time, nx, ny)

    return cached(f"wx:{nx},{ny}", 1800, load)


def summarize_weather(items, past, base, nx, ny):
    n = now_kst()
    today = n.strftime("%Y%m%d")
    hours = {}
    for it in items:
        key = it["fcstDate"] + it["fcstTime"]
        hours.setdefault(key, {})[it["category"]] = it["fcstValue"]
    today_hours = {k: v for k, v in hours.items() if k.startswith(today)}
    sky_names = {"1": "맑음", "3": "구름많음", "4": "흐림"}
    pty_names = {"0": "없음", "1": "비", "2": "비/눈", "3": "눈", "4": "소나기"}
    noon = today_hours.get(today + "1200") or (next(iter(today_hours.values())) if today_hours else {})

    def sum_snow(rows):
        return round(sum(parse_snow(r.get("fcstValue")) for r in rows if r.get("category") == "SNO"), 1)

    past_snow = sum_snow([r for r in past if r["fcstDate"] < today or int(r["fcstTime"]) <= n.hour * 100])
    upcoming_snow = sum_snow([r for r in items if r["fcstDate"] == today])
    tmps = [float(v["TMP"]) for v in today_hours.values() if "TMP" in v]
    return {
        "grid": {"nx": nx, "ny": ny},
        "base": base,
        "sky": sky_names.get(noon.get("SKY", ""), "-"),
        "pty": pty_names.get(noon.get("PTY", ""), "-"),
        "tmpMax": max(tmps) if tmps else None,
        "tmpMin": min(tmps) if tmps else None,
        "pop": noon.get("POP"),
        "snow": {
            "recentCm": past_snow,      # 어제~현재 예보 신적설 합
            "todayCm": upcoming_snow,   # 오늘 예보 신적설 합
            "likelyOnGround": past_snow >= 1.0 or upcoming_snow >= 1.0,
        },
    }


# ---------------------------------------------------------------- 건강보험심사평가원: 질병정보서비스
DISEASE_URL = "https://apis.data.go.kr/B551182/diseaseInfoService1"


def fetch_disease(op, code, extra=None):
    d = DISEASES.get(code)
    if not d:
        raise ApiError("400", "지원하지 않는 상병코드")

    def load():
        last = None
        for year in range(now_kst().year - 1, now_kst().year - 4, -1):
            params = {"pageNo": 1, "numOfRows": 100, "year": year, "sickCd": code,
                      "sickType": d["sickType"], "medTp": 1, "_type": "json", **(extra or {})}
            try:
                items = items_of(call_api(f"{DISEASE_URL}/{op}", params))
            except ApiError as e:
                last = e
                continue
            if items:
                return {"year": year, "code": code, "name": d["name"], "items": items}
        raise last or ApiError("99", "질병 통계 없음")

    return cached(f"dz:{op}:{code}", 86400, load)


def disease_by_area(code):
    res = fetch_disease("getDissByAreaStats1", code)
    pop = population_or_none(res["year"])
    rows = []
    for r in REGIONS:
        match = next((i for i in res["items"] if str(i.get("lcName", "")).startswith(r["hira"][:2])), None)
        cnt = int(match["ptntCnt"]) if match else None
        people = pop["regions"][r["areaNo"][:2]]["total"] if pop else r["pop"] * 10000
        rows.append({"areaNo": r["areaNo"], "name": r["name"], "patients": cnt, "population": people,
                     "per100k": round(cnt / people * 100000, 1) if cnt is not None else None})
    total = sum(x["patients"] or 0 for x in rows)
    people = pop["national"]["total"] if pop else sum(r["pop"] for r in REGIONS) * 10000
    return {"year": res["year"], "code": code, "name": res["name"], "regions": rows,
            "popSource": f"행정안전부 주민등록인구 {pop['ym'][:4]}.{pop['ym'][4:]}" if pop else "인구 근사값",
            "national": {"patients": total, "per100k": round(total / people * 100000, 1)}}


def disease_by_age(code):
    res = fetch_disease("getDissByGenderAgeStats1", code, {"ageType": "AGE_10"})
    return {"year": res["year"], "code": code, "name": res["name"],
            "rows": [{"age": i.get("age"), "sex": i.get("sex"), "patients": int(i.get("ptntCnt", 0))} for i in res["items"]]}


def age_low(label):
    """심평원 연령 라벨('0_9세', '80_89세', '90세이상' 등) → 시작 나이."""
    digits = ""
    for ch in str(label):
        if ch.isdigit():
            digits += ch
        elif digits:
            break
    return int(digits) if digits else None


def disease_age_rate(code):
    """연령대별(10세 단위, 80세 이상 통합) 인구 10만 명당 진료인원 = 심평원 진료인원 ÷ 행안부 주민등록인구."""
    dz = disease_by_age(code)
    pop = population(dz["year"])
    buckets = {lo: {"patients": 0, "m": 0, "f": 0} for lo in range(0, 90, 10)}
    for row in dz["rows"]:
        lo = age_low(row["age"])
        if lo is None:
            continue
        b = buckets[min(lo // 10 * 10, 80)]
        b["patients"] += row["patients"]
        b["m" if row["sex"] == "남" else "f"] += row["patients"]
    ages = pop["national"]["ages"]
    groups = []
    for lo, b in buckets.items():
        people = sum(v for a, v in ages.items() if (a >= 80 if lo == 80 else a == lo))
        groups.append({"lo": lo, "label": f"{lo}세 이상" if lo == 80 else f"{lo}–{lo + 9}세", "population": people,
                       **b, "per100k": round(b["patients"] / people * 100000, 1) if people else None})
    total = sum(g["patients"] for g in groups)
    return {"year": dz["year"], "code": code, "name": dz["name"], "popYm": pop["ym"], "groups": groups,
            "overall": round(total / pop["national"]["total"] * 100000, 1)}


# ---------------------------------------------------------------- 행정안전부: 행정동별(통반단위) 성·연령별 주민등록 인구수
POP_URL = "https://apis.data.go.kr/1741000/admmSexdAgePpltn/selectAdmmSexdAgePpltn"


def population(year=None):
    """17개 시도의 10세 단위 연령별 인구 (남+여).
    질병통계와 같은 해의 12월 인구를 우선 사용. 2026년 광주·전남 통합(전남광주통합특별시) 이후 월은
    질병통계의 시도 구분(17개)과 맞지 않으므로, 17개 시도가 모두 있는 가장 가까운 월을 사용."""
    def months():
        if year:
            yield f"{year}12"
        n = now_kst()
        for back in range(1, 25):
            y, m = n.year, n.month - back
            while m <= 0:
                y, m = y - 1, m + 12
            yield f"{y}{m:02d}"

    def load():
        last = None
        needed = {r["areaNo"][:2] for r in REGIONS}
        for ym in months():
            try:
                _, _, data = get_json(POP_URL, {"admmCd": "1100000000", "srchFrYm": ym, "srchToYm": ym, "lv": "1",
                                                "regSeCd": "1", "type": "JSON", "numOfRows": 30, "pageNo": 1})
            except (ApiError, OSError, ValueError) as e:
                last = e
                continue
            resp = data.get("Response") or data.get("response") or {}
            head = resp.get("head") or resp.get("header") or {}
            if str(head.get("resultCode")) not in ("0", "00"):
                last = ApiError(str(head.get("resultCode")), head.get("resultMsg", ""))
                continue
            items = (resp.get("items") or {}).get("item") or []
            items = items if isinstance(items, list) else [items]
            if not needed <= {str(it.get("admmCd", ""))[:2] for it in items}:
                continue
            regions = {}
            for it in items:
                ages = {a: int(it.get(f"male{a}AgeNmprCnt") or 0) + int(it.get(f"feml{a}AgeNmprCnt") or 0)
                        for a in range(0, 110, 10)}
                regions[str(it["admmCd"])[:2]] = {"name": it.get("ctpvNm"), "total": int(it["totNmprCnt"]), "ages": ages}
            national = {"total": sum(r["total"] for r in regions.values()),
                        "ages": {a: sum(r["ages"][a] for r in regions.values()) for a in range(0, 110, 10)}}
            return {"ym": ym, "regions": regions, "national": national}
        raise last or ApiError("99", "주민등록 인구 자료 없음")

    return cached(f"pop:{year}", 86400, load)


def population_or_none(year=None):
    try:
        return population(year)
    except Exception:  # noqa: BLE001 - 인구 API 장애 시 근사값으로 계속
        return None


# ---------------------------------------------------------------- 건강보험심사평가원: 병원정보서비스 (피부과)
HOSP_URL = "https://apis.data.go.kr/B551182/hospInfoServicev2/getHospBasisList"


def fetch_hospitals(lat, lon, radius):
    def load():
        body = call_api(HOSP_URL, {"pageNo": 1, "numOfRows": 30, "dgsbjtCd": "14", "xPos": lon, "yPos": lat,
                                   "radius": radius, "_type": "json"}, timeout=70, tries=1)
        out = []
        for h in items_of(body):
            try:
                out.append({"name": h.get("yadmNm"), "type": h.get("clCdNm"), "addr": h.get("addr"),
                            "tel": h.get("telno"), "lat": float(h.get("YPos")), "lon": float(h.get("XPos")),
                            "distance": round(float(h.get("distance", 0)))})
            except (TypeError, ValueError):
                continue
        out.sort(key=lambda h: h["distance"])
        return out

    return cached(f"hosp:{lat:.3f},{lon:.3f},{radius}", 3600, load)


# ---------------------------------------------------------------- 고도: Open-Meteo Elevation (무료, 인증키 없음, Copernicus DEM 90m)
ELEV_URL = "https://api.open-meteo.com/v1/elevation"


ELEV_FALLBACK_URL = "https://api.opentopodata.org/v1/srtm90m"


def _get_plain_json(url, timeout=7):
    req = urllib.request.Request(url, headers={"User-Agent": "uv-health-map/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_elevation(lat, lon):
    """Open-Meteo 고도 API → 실패(클라우드 공용 IP의 요청 제한 429 등) 시 OpenTopoData(SRTM 90m)로 대체."""
    def load():
        errors = []
        try:
            q = urllib.parse.urlencode({"latitude": f"{lat:.4f}", "longitude": f"{lon:.4f}"})
            vals = _get_plain_json(f"{ELEV_URL}?{q}").get("elevation") or []
            if vals and vals[0] is not None:
                return {"elevation": max(0, round(float(vals[0]))), "source": "Open-Meteo Elevation API (Copernicus DEM 90m)"}
        except (OSError, ValueError) as e:
            errors.append(f"Open-Meteo {e}")
        try:
            res = _get_plain_json(f"{ELEV_FALLBACK_URL}?locations={lat:.4f},{lon:.4f}").get("results") or []
            if res and res[0].get("elevation") is not None:
                return {"elevation": max(0, round(float(res[0]["elevation"]))), "source": "OpenTopoData (SRTM 90m)"}
        except (OSError, ValueError) as e:
            errors.append(f"OpenTopoData {e}")
        raise ApiError("ELEV", "고도 조회 실패: " + "; ".join(errors or ["자료 없음"]))

    return cached(f"elev:{lat:.4f},{lon:.4f}", 86400 * 7, load)


# ---------------------------------------------------------------- 산림청: 산정보 서비스 (산 이름 → 높이)
MNT_URL = "https://apis.data.go.kr/1400000/service/cultureInfoService2/mntInfoOpenAPI2"


def search_mountains(word):
    word = word.strip()[:20]
    if not word:
        return {"items": []}

    def load():
        body = call_api(MNT_URL, {"searchWrd": word, "pageNo": 1, "numOfRows": 20, "_type": "json"})
        out, seen = [], set()
        for it in items_of(body):
            try:
                high = round(float(it.get("mntihigh")))
            except (TypeError, ValueError):
                continue
            name = str(it.get("mntiname", "")).strip()
            addr = str(it.get("mntiadd", "")).strip()
            key = (name, high, addr[:6])
            if not name or high <= 0 or key in seen:
                continue
            seen.add(key)
            out.append({"name": name, "height": high, "addr": addr})
        # 검색어와 이름이 정확히 같은 산을 먼저
        out.sort(key=lambda m: (m["name"] != word, -m["height"]))
        return {"items": out[:10]}

    return cached(f"mnt:{word}", 86400, load)


# ---------------------------------------------------------------- HTTP 핸들러
def nearest_region(lat, lon):
    return min(REGIONS, key=lambda r: (r["lat"] - lat) ** 2 + ((r["lon"] - lon) * math.cos(math.radians(lat))) ** 2)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=STATIC, **kw)

    def end_headers(self):
        # 정적 파일(HTML·JS·CSS)은 매번 최신 여부를 확인하게 함 → 배포 후 예전 파일이 섞여 화면이 깨지는 문제 방지
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("[%s] %s\n" % (now_kst().strftime("%H:%M:%S"), fmt % args))

    def send_json(self, obj, status=200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        if not url.path.startswith("/api/"):
            return super().do_GET()
        q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        try:
            if not SERVICE_KEY:
                raise ApiError("KEY", "인증키가 없습니다. config.local.json 을 확인하세요.")
            self.send_json(self.route(url.path, q))
        except ApiError as e:
            self.send_json({"error": str(e)}, 502)
        except Exception as e:  # noqa: BLE001
            self.send_json({"error": f"{type(e).__name__}: {e}"}, 500)

    def route(self, path, q):
        if path == "/api/health":
            # 배포 점검용: 키 전체는 보여주지 않고 길이·앞뒤 4자리만, 그리고 기상청 호출 결과 상태
            k = SERVICE_KEY
            probe = {}
            try:
                fetch_uv("1100000000")
                probe = {"ok": True}
            except Exception as e:  # noqa: BLE001
                probe = {"ok": False, "error": str(e)}
            return {"keyLength": len(k), "keyHead": k[:4], "keyTail": k[-4:], "kmaProbe": probe,
                    "kmaApihubKey": bool(KMA_KEY), "obsRows": len(OBS.rows), "obsLastDate": OBS.last_date()}
        if path == "/api/meta":
            return {"regions": REGIONS, "diseases": DISEASES, "normals": {"source": "kma_apihub_obs", "lastDate": OBS.last_date()},
                    "now": now_kst().isoformat()}
        if path == "/api/obs/meta":
            return obs_meta()
        if path == "/api/obs/anomaly":
            return obs_anomaly(q.get("station", "108"), q.get("variable", "UV-B"), q.get("date", ""))
        if path == "/api/obs/nearest":
            usable = {s for (s, _v) in OBS.series}
            sid, km = uv_obs.nearest_station(OBS_STATIONS, float(q["lat"]), float(q["lon"]), usable)
            return {"station": sid, "km": km, "name": OBS.station_name(sid) if sid else None}
        if path == "/api/overview":
            with ThreadPoolExecutor(max_workers=6) as ex:
                results = list(ex.map(lambda r: safe(region_summary, r), REGIONS))
            return {"regions": results}
        if path == "/api/region":
            r = REGION_BY_AREA.get(q.get("areaNo", ""))
            if not r:
                r = nearest_region(float(q["lat"]), float(q["lon"]))
            return region_summary(r)
        if path == "/api/weather":
            return fetch_weather(float(q["lat"]), float(q["lon"]))
        if path == "/api/disease/area":
            return disease_by_area(q.get("code", "L55"))
        if path == "/api/disease/age":
            return disease_by_age(q.get("code", "L55"))
        if path == "/api/elevation":
            return fetch_elevation(float(q["lat"]), float(q["lon"]))
        if path == "/api/mountains":
            return search_mountains(q.get("q", ""))
        if path == "/api/disease/agerate":
            return disease_age_rate(q.get("code", "L55"))
        if path == "/api/population":
            p = population(q.get("year"))
            return {"ym": p["ym"], "national": p["national"],
                    "regions": {k: {"name": v["name"], "total": v["total"]} for k, v in p["regions"].items()}}
        if path == "/api/hospitals":
            return {"items": fetch_hospitals(float(q["lat"]), float(q["lon"]), int(q.get("radius", 3000)))}
        raise ApiError("404", "알 수 없는 경로")


def safe(fn, region):
    try:
        return fn(region)
    except Exception as e:  # noqa: BLE001
        return {"region": region, "error": str(e)}


if __name__ == "__main__":
    if not SERVICE_KEY:
        print("경고: 인증키가 없습니다. config.local.json 에 {\"serviceKey\": \"...\"} 를 넣어 주세요.")
    print(f"자외선 건강지도: http://localhost:{PORT}  (bind {HOST})", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
