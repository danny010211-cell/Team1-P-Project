"""기상청 전국 해수욕장 날씨 API에서 해수욕장 예보 지점 목록을 만든다.

API는 해수욕장 번호(beach_num)만 받고 이름·좌표 목록은 주지 않는다. 그래서 번호를 1부터 차례로
조회해서 응답에 들어 있는 예보 격자(nx, ny)와 조위 관측소 이름(tiStnld)을 모으고, 격자를 위경도로
되돌려(격자 중심, 약 5km 정확도) data/beach_points.json 에 저장한다.

실행: python3 tools/build_beach_index.py   (인증키는 .env 의 DATA_GO_KR_KEY)
"""
import json
import math
import os
import sys
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import server  # noqa: E402

BEACH = "https://apis.data.go.kr/1360000/BeachInfoservice/"
MAX_NUM = 460          # 서비스 설명은 '330여 곳'. 번호가 중간에 비어 있을 수 있어 넉넉히 조회
OUT = os.path.join(ROOT, "data", "beach_points.json")


def grid_to_latlon(x, y):
    """latlon_to_grid 의 역변환 (기상청 LCC 격자 → 격자 중심 위경도)."""
    RE, GRID, SLAT1, SLAT2, OLON, OLAT, XO, YO = 6371.00877, 5.0, 30.0, 60.0, 126.0, 38.0, 43, 136
    D = math.pi / 180.0
    re = RE / GRID
    slat1, slat2, olon, olat = SLAT1 * D, SLAT2 * D, OLON * D, OLAT * D
    sn = math.log(math.cos(slat1) / math.cos(slat2)) / math.log(
        math.tan(math.pi * 0.25 + slat2 * 0.5) / math.tan(math.pi * 0.25 + slat1 * 0.5))
    sf = math.tan(math.pi * 0.25 + slat1 * 0.5) ** sn * math.cos(slat1) / sn
    ro = re * sf / math.tan(math.pi * 0.25 + olat * 0.5) ** sn
    xn, yn = x - XO, ro - (y - YO)
    ra = math.copysign(math.sqrt(xn * xn + yn * yn), sn)
    alat = 2.0 * math.atan((re * sf / ra) ** (1.0 / sn)) - math.pi * 0.5
    if abs(xn) <= 0.0:
        theta = 0.0
    elif abs(yn) <= 0.0:
        theta = math.pi * 0.5 * (1 if xn > 0 else -1)
    else:
        theta = math.atan2(xn, yn)
    alon = theta / sn + olon
    return round(alat / D, 4), round(alon / D, 4)


def probe(num):
    n = server.now_kst()
    base_date, base_time = server.vilage_base(n)
    try:
        body = server.call_api(BEACH + "getVilageFcstBeach", {"pageNo": 1, "numOfRows": 1, "dataType": "JSON",
                                                              "base_date": base_date, "base_time": base_time, "beach_num": num})
        items = server.items_of(body)
    except Exception:  # noqa: BLE001
        return None
    if not items:
        return None
    nx, ny = int(items[0]["nx"]), int(items[0]["ny"])
    tide = None
    try:
        t = server.items_of(server.call_api(BEACH + "getTideInfoBeach", {"pageNo": 1, "numOfRows": 1, "dataType": "JSON",
                                                                         "base_date": n.strftime("%Y%m%d"), "beach_num": num}))
        tide = (t[0].get("tiStnld") or "").strip() or None if t else None
    except Exception:  # noqa: BLE001
        pass
    lat, lon = grid_to_latlon(nx, ny)
    return {"num": num, "nx": nx, "ny": ny, "lat": lat, "lon": lon, "tideStation": tide}


def main():
    # 역변환 확인: 서울 대표 지점 격자(60,127)를 되돌리면 다시 같은 격자가 나와야 함
    lat, lon = grid_to_latlon(60, 127)
    assert server.latlon_to_grid(lat, lon) == (60, 127), (lat, lon)
    with ThreadPoolExecutor(max_workers=6) as ex:
        rows = [r for r in ex.map(probe, range(1, MAX_NUM + 1)) if r]
    rows.sort(key=lambda r: r["num"])
    out = {"generated": server.now_kst().strftime("%Y-%m-%d"),
           "source": "기상청 전국 해수욕장 날씨 조회서비스 (번호별 예보 격자·조위 관측소)",
           "note": "API가 해수욕장 이름을 주지 않아 번호와 위치(예보 격자 중심, 약 5km 정확도)만 저장",
           "count": len(rows), "points": rows}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("beach points:", len(rows), "→", OUT)


if __name__ == "__main__":
    main()
