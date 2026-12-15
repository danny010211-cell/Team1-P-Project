"""
연구 분석 1단계: 기상청 지상(종관, ASOS) 일자료 수집 → analysis/data/asos_daily.csv

  analysis/.venv/bin/python analysis/fetch_asos.py

자외선 관측소와 같은 번호의 ASOS 지점(없으면 가까운 지점)의 2016-01-01~2026-12-09 일자료를
지점·연도 단위로 받아 analysis/data/asos_chunks/에 저장(인증키 없음)하고, 하나의 CSV로 합친다.
이미 받은 청크는 다시 받지 않는다(중간에 끊겨도 이어받기).
"""
import csv
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

ASOS_FOR_UV = {"13": "185", "132": "129"}   # server.py ASOS_FOR_UV와 같음 (고산센터→고산, 안면도→서산)
START_YEAR, END_DATE = 2016, "20261209"
CHUNK_DIR = os.path.join(HERE, "data", "asos_chunks")
OUT_CSV = os.path.join(HERE, "data", "asos_daily.csv")
COLUMNS = ["date", "asos_id", "uv_station", "sun_hr", "sun_ratio", "cloud", "solar", "rain", "snow_cm", "ta_avg", "ta_max", "rh"]


def asos_station(uv_station):
    return ASOS_FOR_UV.get(str(uv_station), str(uv_station))


def _num(v):
    try:
        return None if v in (None, "") else float(v)
    except (TypeError, ValueError):
        return None


def parse_items(items):
    out = []
    for it in items:
        sun, dur = _num(it.get("sumSsHr")), _num(it.get("ssDur"))
        rain, snow = _num(it.get("sumRn")), _num(it.get("ddMes"))
        out.append({
            "date": str(it.get("tm", ""))[:10], "asos_id": str(it.get("stnId", "")),
            "sun_hr": sun, "sun_ratio": round(sun / dur * 100, 2) if sun is not None and dur else None,
            "cloud": _num(it.get("avgTca")), "solar": _num(it.get("sumGsr")),
            "rain": 0.0 if rain is None else rain,          # 빈칸 = 강수 없음
            "snow_cm": 0.0 if snow is None else snow,       # 빈칸 = 적설 없음
            "ta_avg": _num(it.get("avgTa")), "ta_max": _num(it.get("maxTa")), "rh": _num(it.get("avgRhm")),
        })
    return out


def fetch_chunk(asos_id, year, out_dir, caller=None):
    path = os.path.join(out_dir, f"{asos_id}_{year}.json")
    if os.path.exists(path):
        return path
    import server
    caller = caller or server.call_api
    end = min(f"{year}1231", END_DATE)
    items = server.items_of(caller(server.ASOS_DAY_URL, {
        "pageNo": 1, "numOfRows": 999, "dataType": "JSON", "dataCd": "ASOS", "dateCd": "DAY",
        "startDt": f"{year}0101", "endDt": end, "stnIds": asos_id}))
    os.makedirs(out_dir, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False)   # 응답 본문만 저장 (요청 주소·키 없음)
    return path


def uv_stations():
    import uv_obs
    rows = {}
    with open(uv_obs.DAILY_CSV if hasattr(uv_obs, "DAILY_CSV") else os.path.join(ROOT, "data", "uv_obs_daily.csv"), encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["quality_flag"] == "ok":
                rows[r["station_id"]] = rows.get(r["station_id"], 0) + 1
    return sorted((s for s, n in rows.items() if n >= 365), key=int)   # 1일짜리 지점(고산 185) 제외


def main():
    out = []
    for sid in uv_stations():
        aid = asos_station(sid)
        n0 = len(out)
        for y in range(START_YEAR, int(END_DATE[:4]) + 1):
            try:
                path = fetch_chunk(aid, y, CHUNK_DIR)
            except Exception as e:  # 한 청크가 실패해도 나머지는 계속
                print(f"  {sid}->{aid} {y}: 실패 {e}")
                continue
            with open(path, encoding="utf-8") as f:
                for r in parse_items(json.load(f)):
                    r["uv_station"] = sid
                    out.append(r)
        print(f"{sid} -> ASOS {aid}: {len(out) - n0}일")
    with open(OUT_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS)
        w.writeheader()
        w.writerows(out)
    print(f"저장: {OUT_CSV} ({len(out)}행)")


if __name__ == "__main__":
    main()
