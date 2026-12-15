import os, sys
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, ROOT)
import uv_obs as u

PAPER15 = ["13", "105", "108", "112", "115", "131", "132", "133", "138", "143", "146", "152", "156", "159", "165"]
NAME = {"13": "고산(제주)", "105": "강릉", "108": "서울", "112": "인천", "115": "울릉도", "131": "청주", "132": "안면도",
        "133": "대전", "138": "포항", "143": "대구", "146": "전주", "152": "울산", "156": "광주", "159": "부산", "165": "목포"}
SIDO = {"13": "제주", "105": "강원", "108": "서울", "112": "인천", "131": "충북", "132": "충남", "133": "대전",
        "138": "경북", "115": "경북", "143": "대구", "146": "전북", "152": "울산", "156": "광주", "159": "부산", "165": "전남"}

def heights():
    """지점 해발고도(m). UV 목록 우선(5번째 열), 없으면 SFC 목록(5번째 열=노장 해발고도)."""
    ht = {}
    for inf in ("SFC", "UV"):
        for line in open(os.path.join(u.RAW_DIR, f"stations_{inf}.txt"), encoding="utf-8"):
            p = line.split()
            if p and p[0].isdigit():
                try:
                    ht[p[0]] = float(p[4] if inf == "SFC" else p[3])
                except (ValueError, IndexError):
                    pass
    return ht

def load_uvi():
    d = pd.read_csv(os.path.join(HERE, "uvi_daily.csv"), dtype={"station_id": str})
    d = d[d["station_id"].isin(PAPER15)].copy()
    d["date"] = pd.to_datetime(d["date"])
    d["year"], d["month"] = d["date"].dt.year, d["date"].dt.month
    d["season"] = d["month"].map(lambda m: {3: "봄", 4: "봄", 5: "봄", 6: "여름", 7: "여름", 8: "여름",
                                            9: "가을", 10: "가을", 11: "가을"}.get(m, "겨울"))
    return d

def kma_round(x):
    """반올림(0.5 올림)."""
    return np.floor(np.asarray(x, dtype=float) + 0.5)
