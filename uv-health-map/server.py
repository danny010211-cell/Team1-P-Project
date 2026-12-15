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
import http.client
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
# 디지털트윈국토(브이월드) 인증키: 배경지도·주소 찾기. 이름에 한글을 쓴 .env 도 허용
VWORLD_KEY = load_key("DIGITAL_TWIN_KEY", "vworldKey") or load_key("디지털트윈국토_키", "vworldKey")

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
    "L56": {"name": "자외선에 의한 기타 급성 피부변화(광독성·광알레르기 반응 등)", "sickType": "1"},
    "D04": {"name": "피부의 제자리암종(보웬병 등)", "sickType": "1"},
    "L811": {"name": "기미", "sickType": "2"},
    "L812": {"name": "주근깨", "sickType": "2"},
    "H111": {"name": "결막 변성 및 침착물(검열반 등)", "sickType": "2"},
    "L930": {"name": "원반모양홍반루푸스", "sickType": "2"},
}

# 실제 관측 자료 (data/uv_obs_daily.csv, tools/build_obs_daily.py 로 생성)
OBS_STATIONS = uv_obs.load_stations()
OBS = uv_obs.ObsStore.from_csv(stations=OBS_STATIONS) if os.path.exists(uv_obs.DAILY_CSV) else uv_obs.ObsStore(stations=OBS_STATIONS)
OBS_LOCK = threading.Lock()
OBS_STORED_LAST = OBS.last_date()  # 저장된 자료(CSV)의 마지막 날짜. 실시간 보충은 이 날짜 이후만 대상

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
    """자외선지수 예보. 화면의 기준값은 '오늘 예보 최대'(오늘 하루 중 가장 높은 예보값).
    18시 발표에는 오늘 낮 시간이 없어 오늘 최대가 0으로 보이므로, 오늘 낮(12시)이 담긴
    이전 발표(오늘 06시)까지 함께 받아 합친다. 같은 시각은 최신 발표값을 쓴다."""
    def raw(issued):
        def get():
            body = call_api(UV_URL, {"pageNo": 1, "numOfRows": 10, "dataType": "JSON",
                                     "areaNo": area_no, "time": issued.strftime("%Y%m%d%H")})
            items = items_of(body)
            return items[0] if items else None
        return cached(f"uvraw:{area_no}:{issued:%Y%m%d%H}", 6 * 3600, get)

    def load():
        last_err = None
        noon = now_kst().strftime("%Y-%m-%dT12:00")
        got = []  # [(발표시각, 시간별 값)] 최신 발표부터
        for issued in uv_issue_candidates():
            try:
                item = raw(issued)
            except ApiError as e:
                last_err = e
                continue
            if not item:
                continue
            got.append((issued, uv_slots(item, issued)))
            if any(s["time"] == noon for _, sl in got for s in sl):
                break
        if not got:
            raise last_err or ApiError("99", "자외선지수 자료 없음")
        merged = {}
        for _, sl in reversed(got):  # 오래된 발표부터 덮어써서 같은 시각은 최신값
            merged.update({s["time"]: s for s in sl})
        today_from = next((i for i, sl in reversed(got) if any(s["time"] == noon for s in sl)), got[0][0])
        return parse_uv(sorted(merged.values(), key=lambda s: s["time"]), got[0][0], today_from)

    return cached(f"uv:{area_no}", 1800, load)


def uv_slots(item, issued):
    slots = []
    for k, v in item.items():
        if k.startswith("h") and k[1:].isdigit() and v not in ("", None):
            t = issued + timedelta(hours=int(k[1:]))
            slots.append({"time": t.strftime("%Y-%m-%dT%H:00"), "uvi": int(float(v))})
    return slots


def parse_uv(slots, issued, today_from=None):
    today = now_kst().strftime("%Y-%m-%d")
    tomorrow = (now_kst() + timedelta(days=1)).strftime("%Y-%m-%d")

    def day_max(d):
        vals = [s["uvi"] for s in slots if s["time"].startswith(d)]
        return max(vals) if vals else None

    return {
        "issued": issued.strftime("%Y-%m-%dT%H:00"),
        "todayIssued": (today_from or issued).strftime("%Y-%m-%dT%H:00"),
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
                           out["targetDay"], out["absolute"]["uvi"],
                           uv["todayIssued"] if out["targetDay"] == uv["todayIssued"][:10] else uv["issued"])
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
    # 기준은 저장된 자료의 끝 날짜. 보충으로 늘어난 '가장 최근 날짜'를 기준으로 쓰면
    # 더 늦은 날짜를 먼저 받은 뒤 그 앞의 빈 날짜를 다시 받지 못한다(12-12 보충 후 12-10·11 공백).
    last = OBS_STORED_LAST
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


_SUMMARY_PATH = os.path.join(ROOT, "data", "uv_obs_summary.json")


def obs_summary():
    """tools/build_obs_summary.py 가 만든 전체 판정 요약"""
    if not os.path.exists(_SUMMARY_PATH):
        raise ApiError("NO_DATA", "요약 파일이 없습니다. python tools/build_obs_summary.py 를 실행하세요")
    with open(_SUMMARY_PATH, encoding="utf-8") as f:
        return json.load(f)


def obs_anomaly(station, variable, iso, with_samples=False):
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
    if with_samples:  # 화면의 분포 그래프용: 비교에 쓴 과거 표본값
        b = OBS.baseline(station, variable, iso)
        r["samples"] = [round(v, 4) for v in b["values"]]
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
    # 오후 발표분에는 이미 지난 시간이 빠져 있으므로, 기상청 일 최고(TMX)·최저(TMN) 예보가 있으면 함께 반영
    for r in list(items) + list(past):
        if r.get("fcstDate") == today and r.get("category") in ("TMX", "TMN"):
            try:
                tmps.append(float(r["fcstValue"]))
            except (TypeError, ValueError):
                pass
    # 지금 시각에 가장 가까운 예보 시간(현재 시각 이후 첫 칸): 오늘의 날씨 칸에 사용
    cur_key = n.strftime("%Y%m%d%H00")
    later = sorted(k for k in hours if k >= cur_key)
    cur = hours[later[0]] if later else {}

    def num(v):
        try:
            return float(v)
        except (TypeError, ValueError):
            return None

    now_info = {
        "time": (later[0][8:10] + ":00") if later else None,
        "tmp": num(cur.get("TMP")),
        "sky": sky_names.get(cur.get("SKY", ""), None),
        "pty": pty_names.get(cur.get("PTY", ""), None),
        "pop": num(cur.get("POP")),
        "wind": num(cur.get("WSD")),
        "humidity": num(cur.get("REH")),
    } if cur else None
    return {
        "now": now_info,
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



# ================================================================ 추가 연동 API (업그레이드)
def get_text(url, params, timeout=25, key_name="serviceKey"):
    """공공데이터포털 XML 전용 API 등 원문 텍스트 호출"""
    q = urllib.parse.urlencode({key_name: SERVICE_KEY, **params})
    req = urllib.request.Request(f"{url}?{q}", headers={"User-Agent": "uv-health-map/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            text = resp.read().decode("utf-8")
    except TimeoutError:
        raise ApiError("TIMEOUT", "기관 서버 응답 시간 초과")
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise ApiError("NOT_REGISTERED", NOT_REGISTERED_MSG)
        raise ApiError(str(e.code), "기관 서버 오류")
    if "SERVICE_KEY_IS_NOT_REGISTERED" in text:
        raise ApiError("NOT_REGISTERED", NOT_REGISTERED_MSG)
    return text


def _as_list(x):
    if not x:
        return []
    return x if isinstance(x, list) else [x]


# ---------------------------------------------------------------- 한국천문연구원: 출몰시각 (일출·남중·일몰)
SUN_URL = "https://apis.data.go.kr/B090041/openapi/service/RiseSetInfoService/getLCRiseSetInfo"


def _hhmm(v):
    t = str(v or "").strip()
    if not t or t in ("-", "--"):
        return None
    t = t.zfill(6 if len(t) > 4 else 4)
    return f"{t[0:2]}:{t[2:4]}"


def fetch_sun(lat, lon, day=None):
    day = day or now_kst().strftime("%Y%m%d")

    def load():
        body = call_api(SUN_URL, {"locdate": day, "latitude": f"{lat:.2f}", "longitude": f"{lon:.2f}",
                                  "dnYn": "Y", "_type": "json"})
        it = items_of(body)
        if not it:
            raise ApiError("NO_DATA", "출몰시각 자료 없음")
        it = it[0]
        return {"date": day, "sunrise": _hhmm(it.get("sunrise")), "transit": _hhmm(it.get("suntransit")),
                "sunset": _hhmm(it.get("sunset")), "civilDawn": _hhmm(it.get("civilm")), "civilDusk": _hhmm(it.get("civile")),
                "source": "한국천문연구원 출몰시각 정보"}

    return cached(f"sun:{day}:{lat:.2f},{lon:.2f}", 86400, load)


# ---------------------------------------------------------------- 한국천문연구원: 특일 정보 (공휴일)
HOLIDAY_URL = "https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo"


def fetch_holidays(year, month):
    def load():
        body = call_api(HOLIDAY_URL, {"solYear": f"{year:04d}", "solMonth": f"{month:02d}", "numOfRows": 50, "_type": "json"})
        out = {}
        for it in items_of(body):
            d = str(it.get("locdate", ""))
            if len(d) == 8 and it.get("isHoliday") == "Y":
                out[f"{d[0:4]}-{d[4:6]}-{d[6:8]}"] = it.get("dateName")
        return out

    return cached(f"hol:{year}{month:02d}", 86400, load)


def holidays_between(d0, d1):
    out, y, m = {}, d0.year, d0.month
    while (y, m) <= (d1.year, d1.month):
        try:
            out.update(fetch_holidays(y, m))
        except ApiError:
            pass
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


# ---------------------------------------------------------------- 기상청: 중기예보 (5~10일 뒤 날씨·기온)
MID_LAND_URL = "https://apis.data.go.kr/1360000/MidFcstInfoService/getMidLandFcst"
MID_TA_URL = "https://apis.data.go.kr/1360000/MidFcstInfoService/getMidTa"
# 시·도 → (육상예보 구역, 기온 예보 지점)
MID_REG = {
    "1100000000": ("11B00000", "11B10101", "서울"), "2600000000": ("11H20000", "11H20201", "부산"),
    "2700000000": ("11H10000", "11H10701", "대구"), "2800000000": ("11B00000", "11B20201", "인천"),
    "2900000000": ("11F20000", "11F20501", "광주"), "3000000000": ("11C20000", "11C20401", "대전"),
    "3100000000": ("11H20000", "11H20101", "울산"), "3611000000": ("11C20000", "11C20404", "세종"),
    "4100000000": ("11B00000", "11B20601", "수원"), "5100000000": ("11D10000", "11D10301", "춘천"),
    "4300000000": ("11C10000", "11C10301", "청주"), "4400000000": ("11C20000", "11C20104", "홍성"),
    "5200000000": ("11F10000", "11F10201", "전주"), "4600000000": ("11F20000", "21F20801", "목포"),
    "4700000000": ("11H10000", "11H10501", "안동"), "4800000000": ("11H20000", "11H20301", "창원"),
    "5000000000": ("11G00000", "11G00201", "제주"),
}


def mid_tmfc(now=None):
    """중기예보는 06시·18시 발표. 가장 최근 발표 시각"""
    now = now or now_kst()
    if now.hour >= 18:
        t = now.replace(hour=18)
    elif now.hour >= 6:
        t = now.replace(hour=6)
    else:
        t = (now - timedelta(days=1)).replace(hour=18)
    return t.replace(minute=0, second=0, microsecond=0)


def fetch_midterm(area_no):
    if area_no not in MID_REG:
        raise ApiError("400", "알 수 없는 지역")
    land_id, ta_id, ta_name = MID_REG[area_no]
    tm = mid_tmfc()

    def load():
        last = None
        for t in (tm, tm - timedelta(hours=12)):  # 발표 직후 자료가 아직 없으면 직전 발표 사용
            key = t.strftime("%Y%m%d%H%M")
            try:
                land = items_of(call_api(MID_LAND_URL, {"pageNo": 1, "numOfRows": 10, "dataType": "JSON", "regId": land_id, "tmFc": key}))
                ta = items_of(call_api(MID_TA_URL, {"pageNo": 1, "numOfRows": 10, "dataType": "JSON", "regId": ta_id, "tmFc": key}))
            except ApiError as e:
                last = e
                continue
            if not land or not ta:
                continue
            land, ta = land[0], ta[0]
            base = t.date()
            days = []
            for n in range(3, 11):
                if f"taMax{n}" not in ta and f"wf{n}Am" not in land and f"wf{n}" not in land:
                    continue
                d = base + timedelta(days=n)
                days.append({
                    "date": d.isoformat(), "n": n,
                    "wfAm": land.get(f"wf{n}Am") or land.get(f"wf{n}"), "wfPm": land.get(f"wf{n}Pm") or land.get(f"wf{n}"),
                    "rnAm": land.get(f"rnSt{n}Am", land.get(f"rnSt{n}")), "rnPm": land.get(f"rnSt{n}Pm", land.get(f"rnSt{n}")),
                    "taMin": ta.get(f"taMin{n}"), "taMax": ta.get(f"taMax{n}"),
                })
            if not days:
                continue
            hol = holidays_between(datetime.fromisoformat(days[0]["date"]), datetime.fromisoformat(days[-1]["date"]))
            for dd in days:
                dd["holiday"] = hol.get(dd["date"])
            return {"issued": t.strftime("%Y-%m-%dT%H:%M"), "tempPoint": ta_name, "days": days,
                    "source": "기상청 중기예보 조회서비스 · 한국천문연구원 특일 정보"}
        raise last or ApiError("NO_DATA", "중기예보 자료 없음")

    return cached(f"mid:{area_no}:{tm:%Y%m%d%H}", 3 * 3600, load)


# ---------------------------------------------------------------- 기상청: 지상(종관, ASOS) 일자료·시간자료
ASOS_DAY_URL = "https://apis.data.go.kr/1360000/AsosDalyInfoService/getWthrDataList"
ASOS_HR_URL = "https://apis.data.go.kr/1360000/AsosHourlyInfoService/getWthrDataList"
# 자외선 관측소와 같은 번호의 지상관측소가 없는 경우 가장 가까운 지상관측소
ASOS_FOR_UV = {"13": ("185", "고산"), "132": ("129", "서산")}


def _num(v):
    try:
        return None if v in (None, "") else float(v)
    except (TypeError, ValueError):
        return None


def fetch_asos(uv_station, iso):
    stn, note_name = ASOS_FOR_UV.get(uv_station, (uv_station, None))
    ymd = iso.replace("-", "")
    if iso >= now_kst().strftime("%Y-%m-%d"):
        raise ApiError("NO_DATA", "지상관측 일자료는 다음 날부터 제공됩니다")

    def load():
        day = items_of(call_api(ASOS_DAY_URL, {"pageNo": 1, "numOfRows": 1, "dataType": "JSON", "dataCd": "ASOS", "dateCd": "DAY",
                                               "startDt": ymd, "endDt": ymd, "stnIds": stn}))
        if not day:
            raise ApiError("NO_DATA", "이 관측소의 지상관측 일자료가 없습니다")
        d = day[0]
        hours = []
        try:
            for h in items_of(call_api(ASOS_HR_URL, {"pageNo": 1, "numOfRows": 10, "dataType": "JSON", "dataCd": "ASOS", "dateCd": "HR",
                                                     "startDt": ymd, "startHh": "10", "endDt": ymd, "endHh": "14", "stnIds": stn})):
                hours.append({"time": str(h.get("tm", ""))[11:16], "cloud": _num(h.get("dc10Tca")), "sun": _num(h.get("ss")),
                              "solar": _num(h.get("icsr")), "rain": _num(h.get("rn")), "ta": _num(h.get("ta"))})
        except ApiError:
            pass
        return {"station": stn, "stationName": d.get("stnNm"), "substitute": note_name, "date": iso,
                "sunshineHours": _num(d.get("sumSsHr")), "possibleSunshine": _num(d.get("ssDur")),
                "cloudAvg": _num(d.get("avgTca")), "rain": _num(d.get("sumRn")), "snowDepth": _num(d.get("ddMes")),
                "solarMJ": _num(d.get("sumGsr")), "taMax": _num(d.get("maxTa")), "taMin": _num(d.get("minTa")),
                "hours": hours, "source": "기상청 지상(종관, ASOS) 일자료·시간자료 조회서비스"}

    return cached(f"asos:{stn}:{ymd}", 86400 * 7, load)


# ---------------------------------------------------------------- 산림청 국립산림과학원: 산악기상정보
MTWX_URL = "https://apis.data.go.kr/1400377/mtweather/mountListSearch"


def fetch_mtweather_all():
    def load():
        now = now_kst() - timedelta(minutes=20)
        for back in (0, 60, 120):
            t = now - timedelta(minutes=back)
            t = t.replace(minute=t.minute - t.minute % 10)
            body = call_api(MTWX_URL, {"pageNo": 1, "numOfRows": 1000, "_type": "json", "tm": t.strftime("%Y%m%d%H%M")})
            items = items_of(body)
            valid = [it for it in items if _num(it.get("tm2m")) is not None]
            if len(valid) >= 10:
                return {"tm": t.strftime("%Y-%m-%d %H:%M"), "items": items}
        return {"tm": None, "items": []}

    return cached("mtwx:all", 600, load)


def search_mtweather(word, addr=""):
    """산 이름이 같은 관측소 → 없으면 산 주소(시·군)가 같은 관측소. 어느 방식으로 찾았는지 함께 돌려줌."""
    word = word.strip().replace("_", " ")
    if not word:
        return {"items": []}
    main = word.split()[0]
    data = fetch_mtweather_all()

    def row(it):
        return {"name": str(it.get("obsname", "")).strip(), "obsid": it.get("obsid"), "time": it.get("tm"),
                "ta": _num(it.get("tm2m")), "hm": _num(it.get("hm2m")), "ws": _num(it.get("ws2m")),
                "wd": it.get("wd2mstr"), "rain": _num(it.get("rn")), "ts": _num(it.get("ts"))}

    valid = [it for it in data["items"] if _num(it.get("tm2m")) is not None]
    out = [row(it) for it in valid if main in str(it.get("obsname", ""))]
    how = "name"
    if not out and addr:
        # 예: "강원특별자치도 양양군 서면 ..." → "양양"
        sigun = next((w for w in addr.split()[1:3] if w.endswith(("시", "군"))), "")
        stem = sigun[:-1] if len(sigun) > 2 else sigun[:-1] or sigun
        if stem:
            out = [row(it) for it in valid if str(it.get("obsname", "")).strip().startswith(stem)]
            how = "sigun"
    return {"tm": data["tm"], "match": how if out else None, "items": out[:5], "source": "산림청 국립산림과학원 산악기상정보"}


# ---------------------------------------------------------------- 산림청: 산불발생통계
FIRE_URL = "https://apis.data.go.kr/1400000/forestStusService/getfirestatsservice"


def fetch_fires(region_name):
    today = now_kst()
    start = (today - timedelta(days=365)).strftime("%Y%m%d")

    def load():
        import xml.etree.ElementTree as ET
        text = get_text(FIRE_URL, {"numOfRows": 2000, "pageNo": 1, "searchStDt": start, "searchEdDt": today.strftime("%Y%m%d")})
        root = ET.fromstring(text)
        code = root.findtext(".//resultCode")
        if code not in ("00", "0", None):
            raise ApiError(code, root.findtext(".//resultMsg") or "")
        rows = []
        for it in root.iter("item"):
            g = lambda k: (it.findtext(k) or "").strip()  # noqa: E731
            try:
                d = f"{g('startyear')}-{int(g('startmonth')):02d}-{int(g('startday')):02d}"
            except ValueError:
                continue
            rows.append({"date": d, "si": g("locsi"), "gungu": g("locgungu"), "cause": g("firecause"),
                         "area": _num(g("damagearea"))})
        return rows

    rows = cached(f"fire:{start}", 6 * 3600, load)
    mine = [r for r in rows if r["si"].startswith(region_name)]
    mine.sort(key=lambda r: r["date"], reverse=True)
    return {"region": region_name, "from": f"{start[0:4]}-{start[4:6]}-{start[6:8]}", "count": len(mine),
            "nationCount": len(rows), "area": round(sum(r["area"] or 0 for r in mine), 2), "recent": mine[:5],
            "source": "산림청 산불발생통계(대국민포털)"}


# ---------------------------------------------------------------- 기상청: 전국 해수욕장 날씨 (② 물놀이)
BEACH_URL = "https://apis.data.go.kr/1360000/BeachInfoservice/"
_BEACH_PATH = os.path.join(ROOT, "data", "beach_points.json")   # tools/build_beach_index.py 로 생성


def _beach_points():
    def load():
        if not os.path.exists(_BEACH_PATH):
            return []
        with open(_BEACH_PATH, encoding="utf-8") as f:
            return json.load(f)["points"]
    return cached("beach:points", 86400 * 30, load)


def fetch_beach(lat, lon):
    """가장 가까운 해수욕장 예보 지점의 수온·파고(관측)와 오늘 해변 예보. API가 이름을 주지 않아 번호·거리로 표시."""
    pts = _beach_points()
    if not pts:
        raise ApiError("NO_DATA", "해수욕장 지점 목록이 없습니다 (tools/build_beach_index.py 실행 필요)")

    def km(p):
        dy = (p["lat"] - lat) * 111.0
        dx = (p["lon"] - lon) * 111.0 * math.cos(math.radians(lat))
        return math.hypot(dx, dy)

    p = min(pts, key=km)
    dist = round(km(p), 1)
    num = p["num"]

    def load():
        n = now_kst()
        out = {"num": num, "lat": p["lat"], "lon": p["lon"], "tideStation": p.get("tideStation"),
               "source": "기상청 전국 해수욕장 날씨 조회서비스"}
        st = n.strftime("%Y%m%d%H00")
        for op, key, name in (("getTwBuoyBeach", "tw", "waterTemp"), ("getWhBuoyBeach", "wh", "wave")):
            try:
                it = items_of(call_api(BEACH_URL + op, {"pageNo": 1, "numOfRows": 1, "dataType": "JSON",
                                                         "searchTime": st, "beach_num": num}))
                out[name] = _num(it[0].get(key)) if it else None
                out[name + "Time"] = (it[0].get("tm") if it else None)
            except Exception:  # noqa: BLE001
                out[name] = None
        try:
            bd, bt = vilage_base(n)
            items = items_of(call_api(BEACH_URL + "getVilageFcstBeach", {"pageNo": 1, "numOfRows": 400, "dataType": "JSON",
                                                                         "base_date": bd, "base_time": bt, "beach_num": num}))
            today = n.strftime("%Y%m%d")
            rows = [it for it in items if it.get("fcstDate") == today]
            def vals(cat):
                return [_num(it.get("fcstValue")) for it in rows if it.get("category") == cat and _num(it.get("fcstValue")) is not None]
            tmp, wsd, wav = vals("TMP"), vals("WSD"), vals("WAV")
            out["fcst"] = {"tmpMax": max(tmp) if tmp else None, "windMax": max(wsd) if wsd else None,
                           "waveMax": max(wav) if wav else None, "base": bd + bt}
        except Exception:  # noqa: BLE001
            out["fcst"] = None
        return out

    r = dict(cached(f"beach:{num}", 1800, load))
    r["km"] = dist
    return r


# ---------------------------------------------------------------- 행정안전부 법정동코드 + 기상청 작물별 농업주산지 상세날씨 (② 야외 근무: 농사일)
STANREGION_URL = "https://apis.data.go.kr/1741000/StanReginCd/getStanReginCdList"
FARM_DAY_URL = "https://apis.data.go.kr/1360000/FmlandWthrInfoService/getDayStatistics"


def fetch_sigungu(area_no):
    """선택한 시·도의 시·군·구 목록(법정동코드 10자리). 농업주산지 날씨의 지역 코드로 사용."""
    r = REGION_BY_AREA.get(area_no)
    if not r:
        raise ApiError("400", "알 수 없는 지역")

    def load():
        out, page = [], 1
        sido = area_no[:2]
        while page <= 15:
            q = urllib.parse.urlencode({"serviceKey": SERVICE_KEY, "type": "json", "pageNo": page, "numOfRows": 1000,
                                        "locatadd_nm": r["full"]})
            with urllib.request.urlopen(urllib.request.Request(f"{STANREGION_URL}?{q}", headers={"User-Agent": "uv-health-map/1.0"}),
                                        timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            if "StanReginCd" not in data:
                code = (data.get("RESULT") or {}).get("resultCode", "")
                if code == "INFO-200":   # 해당하는 데이터가 없음
                    break
                raise ApiError(code or "ERR", (data.get("RESULT") or {}).get("resultMsg", "법정동코드 응답 오류"))
            head, rows = data["StanReginCd"][0]["head"], data["StanReginCd"][1]["row"]
            total = int(head[0]["totalCount"])
            for x in rows:
                if x["sido_cd"] == sido and x["umd_cd"] == "000" and x["ri_cd"] == "00" and x["sgg_cd"] != "000":
                    out.append({"code": x["region_cd"], "name": x["locatadd_nm"].replace(r["full"], "").strip()})
            if page * 1000 >= total:
                break
            page += 1
        out.sort(key=lambda x: x["name"])
        if not out and area_no.startswith("36"):   # 세종: 시·군·구가 없는 단층제
            out = [{"code": area_no, "name": r["full"]}]
        return {"region": r["full"], "items": out, "source": "행정안전부 행정표준코드 법정동코드"}

    return cached(f"sgg:{area_no}", 86400 * 7, load)


def fetch_farm_weather(area_id):
    """시·군·구가 농업주산지이면 어제(없으면 그제) 일통계: 기온·습도·강수·일조시간과 주산지 작물."""
    if not (area_id.isdigit() and len(area_id) == 10):
        raise ApiError("400", "지역 코드가 올바르지 않습니다")

    def load():
        n = now_kst()
        for back in (1, 2, 3):
            ymd = (n - timedelta(days=back)).strftime("%Y%m%d")
            try:
                items = items_of(call_api(FARM_DAY_URL, {"pageNo": 1, "numOfRows": 200, "dataType": "JSON",
                                                         "ST_YMD": ymd, "ED_YMD": ymd, "AREA_ID": area_id, "PA_CROP_SPE_ID": ""}))
            except ApiError as e:
                if e.code == "03":      # NO_DATA: 주산지가 아니거나 그날 자료 없음
                    items = []
                else:
                    raise
            if items:
                it = items[0]
                crops = []
                for x in items:
                    nm = x.get("paCropName", "")
                    spe = x.get("paCropSpeName", "")
                    label = nm + (f"({spe})" if spe and spe != "-" else "")
                    if label and label not in crops:
                        crops.append(label)
                return {"isMainArea": True, "areaName": it.get("areaName"), "date": f"{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}",
                        "taMax": _num(it.get("dayMaxTa")), "taMin": _num(it.get("dayMinTa")), "taAvg": _num(it.get("dayAvgTa")),
                        "rhm": _num(it.get("dayAvgRhm")), "rain": _num(it.get("daySumRn")),   # 일조시간(daySumSs)은 확인한 날짜 모두 0으로만 와서 쓰지 않음
                        "wind": _num(it.get("dayAvgWs")), "warnings": int(_num(it.get("wrnCount")) or 0),
                        "crops": crops, "source": "기상청 작물별 농업주산지 상세날씨 조회서비스"}
        return {"isMainArea": False, "source": "기상청 작물별 농업주산지 상세날씨 조회서비스"}

    return cached(f"farm:{area_id}", 6 * 3600, load)


# ---------------------------------------------------------------- 질병관리청: 국민건강영양조사 통계 (③ 건강: 만성질환 유병률 참고)
KNHANES_URL = "https://apis.data.go.kr/1790387/knhanes/statsInfo"


def fetch_knhanes():
    """성인 만성질환 유병률(전국, 최근 조사연도). 자외선과 직접 관련은 없고, '자외선을 피하느라 야외 신체활동을
    줄이지 말자'는 안내의 배경 자료로만 사용."""
    def load():
        out = []
        for typ in ("01", "02", "03", "04"):
            q = urllib.parse.urlencode({"serviceKey": SERVICE_KEY, "pageNo": 1, "numOfRows": 300,
                                        "statsMngCd": "01", "statsTypCd": typ, "resType": "JSON"})
            try:
                with urllib.request.urlopen(urllib.request.Request(f"{KNHANES_URL}?{q}", headers={"User-Agent": "uv-health-map/1.0"}),
                                            timeout=30) as resp:
                    d = json.loads(resp.read().decode("utf-8"))
                d = json.loads(d) if isinstance(d, str) else d
            except Exception:  # noqa: BLE001
                continue
            if str(d.get("response", {}).get("header", {}).get("resultCode")) != "00":
                continue
            it = (d["response"]["body"].get("items") or {}).get("item") or []
            it = [it] if isinstance(it, dict) else it
            if not it:
                continue
            last = max(x["statsYr"] for x in it)
            row = {"name": it[0]["dsesTypNm"], "year": last}
            for x in it:
                if x["statsYr"] == last:
                    key = {"전체 평균": "all", "남자": "male", "여자": "female"}.get(x.get("gndrNm"))
                    if key:
                        row[key] = _num(x.get("statsVl"))
            out.append(row)
        return {"items": out, "source": "질병관리청 국민건강영양조사 통계 (만 19세 이상 유병률, %)"}

    return cached("knhanes", 86400 * 7, load)


# ---------------------------------------------------------------- 생활안전지도(행정안전부): 자외선지수·단기예보 (자료 상태 점검용)
SAFEMAP_KEY = load_key("SAFEMAP_KEY", "safemapKey") or load_key("생활안전정보_키(자외선지수, 단기예보)", "safemapKey")
SAFEMAP_URL = "https://www.safemap.go.kr/openapi2/"


def fetch_safemap_status():
    """생활안전지도 자외선지수(IF_0113)의 가장 최근 발표 시각을 확인. 자료가 오래되었으면 화면의 실시간 판단에는
    쓰지 않고(기상청 자료 사용), 그 사실만 투명하게 보여 준다."""
    if not SAFEMAP_KEY:
        raise ApiError("KEY", "생활안전지도 인증키가 없습니다")

    def load():
        out = {"source": "행정안전부 생활안전지도 OpenAPI"}
        for code, name in (("IF_0113", "uv"), ("IF_0128", "forecast")):
            q = urllib.parse.urlencode({"serviceKey": SAFEMAP_KEY, "numOfRows": 300, "pageNo": 1, "returnType": "json"})
            try:
                with urllib.request.urlopen(urllib.request.Request(f"{SAFEMAP_URL}{code}?{q}", headers={"User-Agent": "uv-health-map/1.0"}),
                                            timeout=30) as resp:
                    items = json.loads(resp.read().decode("utf-8"))["body"]["items"]["item"]
            except Exception as e:  # noqa: BLE001
                out[name] = {"ok": False, "error": type(e).__name__}
                continue
            if name == "uv":
                times = sorted({x.get("occrrnc_dt") for x in items if x.get("occrrnc_dt")})
                latest = times[-1] if times else None
                age_days = None
                if latest:
                    t = datetime.strptime(latest[:10], "%Y%m%d%H").replace(tzinfo=now_kst().tzinfo)
                    age_days = round((now_kst() - t).total_seconds() / 86400, 1)
                out[name] = {"ok": True, "count": len(items), "latest": latest, "ageDays": age_days,
                             "usable": age_days is not None and age_days <= 1}
            else:
                out[name] = {"ok": True, "count": len(items), "hasDate": any("date" in k or "dt" in k for k in items[0]) if items else False}
        return out

    return cached("safemap:status", 3600, load)


# ---------------------------------------------------------------- 디지털트윈국토(브이월드): 주소 찾기, 배경지도
VW_ADDR_URL = "https://api.vworld.kr/req/address"
VW_TILE_URL = "https://api.vworld.kr/req/wmts/1.0.0/{key}/{layer}/{z}/{y}/{x}.{ext}"
VW_LAYERS = {"Base": "png", "white": "png", "midnight": "png", "Hybrid": "png", "Satellite": "jpeg"}
_tile_cache = {}
_tile_lock = threading.Lock()
TILE_CACHE_MAX = 3000


def fetch_address(lat, lon):
    if not VWORLD_KEY:
        raise ApiError("KEY", "디지털트윈국토 인증키가 없습니다")

    def load():
        q = urllib.parse.urlencode({"service": "address", "request": "getAddress", "point": f"{lon:.5f},{lat:.5f}",
                                    "type": "both", "format": "json", "crs": "epsg:4326", "key": VWORLD_KEY})
        data = _get_plain_json(f"{VW_ADDR_URL}?{q}", timeout=10)
        res = data.get("response", {})
        if res.get("status") != "OK":
            return {"text": None}
        r = res["result"][0]
        st = r.get("structure", {})
        return {"text": r.get("text"), "sido": st.get("level1"), "sigungu": st.get("level2"),
                "dong": st.get("level4A") or st.get("level4L"), "source": "디지털트윈국토 주소 API"}

    # 주소는 보조 정보: 디지털트윈국토가 응답하지 않으면(예: 해외 서버에서 연결 거부) 오류 대신 '주소 없음'으로 응답.
    # 실패는 캐시하지 않으므로 서비스가 다시 응답하면 바로 주소가 표시된다.
    try:
        return cached(f"addr:{lat:.4f},{lon:.4f}", 86400, load)
    except (OSError, http.client.HTTPException, ValueError) as e:
        return {"text": None, "unavailable": True, "reason": type(e).__name__}


def fetch_tile(layer, z, y, x):
    """배경지도 타일을 서버가 받아 전달 (인증키를 브라우저에 노출하지 않기 위해)"""
    ext = VW_LAYERS[layer]
    key = (layer, z, y, x)
    with _tile_lock:
        hit = _tile_cache.get(key)
    if hit:
        return hit
    url = VW_TILE_URL.format(key=VWORLD_KEY, layer=layer, z=z, y=y, x=x, ext=ext)
    req = urllib.request.Request(url, headers={"User-Agent": "uv-health-map/1.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = resp.read()
        ctype = resp.headers.get("Content-Type", "image/png")
    if not ctype.startswith("image/"):
        raise ApiError("TILE", "배경지도 타일을 받지 못했습니다")
    with _tile_lock:
        if len(_tile_cache) >= TILE_CACHE_MAX:
            _tile_cache.pop(next(iter(_tile_cache)))
        _tile_cache[key] = (ctype, data)
    return ctype, data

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

    def send_tile(self, path):
        # /api/tiles/{layer}/{z}/{y}/{x}
        parts = path.split("/")[3:]
        try:
            layer, z, y, x = parts[0], int(parts[1]), int(parts[2]), int(parts[3].split(".")[0])
            if layer not in VW_LAYERS or not VWORLD_KEY or not (5 <= z <= 19):
                raise ValueError
            ctype, data = fetch_tile(layer, z, y, x)
        except Exception:  # noqa: BLE001 - 타일 하나 실패는 빈 칸으로
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "public, max-age=86400")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        if not url.path.startswith("/api/"):
            return super().do_GET()
        q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        if url.path.startswith("/api/tiles/"):
            return self.send_tile(url.path)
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
            # 인증키 일부라도 공개 주소에 보이지 않게 길이·존재 여부만 표시
            return {"keyLength": len(k), "kmaProbe": probe, "safemapKey": bool(SAFEMAP_KEY),
                    "kmaApihubKey": bool(KMA_KEY), "vworldKey": bool(VWORLD_KEY),
                    "obsRows": len(OBS.rows), "obsLastDate": OBS.last_date()}
        if path == "/api/meta":
            return {"regions": REGIONS, "baseMaps": bool(VWORLD_KEY), "diseases": DISEASES, "normals": {"source": "kma_apihub_obs", "lastDate": OBS.last_date()},
                    "now": now_kst().isoformat()}
        if path == "/api/obs/meta":
            return obs_meta()
        if path == "/api/obs/anomaly":
            return obs_anomaly(q.get("station", "108"), q.get("variable", "UV-B"), q.get("date", ""), q.get("samples") == "1")
        if path == "/api/obs/summary":
            return obs_summary()
        if path == "/api/sun":
            return fetch_sun(float(q["lat"]), float(q["lon"]))
        if path == "/api/midterm":
            return fetch_midterm(q.get("areaNo", "1100000000"))
        if path == "/api/obs/weather":
            return fetch_asos(q.get("station", "108"), q.get("date", ""))
        if path == "/api/mtweather":
            return search_mtweather(q.get("q", ""), q.get("addr", ""))
        if path == "/api/fires":
            r = REGION_BY_AREA.get(q.get("areaNo", ""))
            if not r:
                raise ApiError("400", "알 수 없는 지역")
            return fetch_fires(r["name"])
        if path == "/api/beach":
            return fetch_beach(float(q["lat"]), float(q["lon"]))
        if path == "/api/sigungu":
            return fetch_sigungu(q.get("areaNo", ""))
        if path == "/api/farmwx":
            return fetch_farm_weather(q.get("areaId", ""))
        if path == "/api/knhanes":
            return fetch_knhanes()
        if path == "/api/safemap/status":
            return fetch_safemap_status()
        if path == "/api/address":
            return fetch_address(float(q["lat"]), float(q["lon"]))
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
