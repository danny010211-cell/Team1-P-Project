"""원자료(관측 시각별)에서 관측소별 일최대 자외선지수(UV-B 지수, 10~14시 정시)를 만든다.
소논문 조작적 정의: 5회 중 3회 이상 관측된 날만 사용."""
import os, sys, csv
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, ROOT)
import uv_obs as u

def build(min_valid=3):
    groups, conflicts = {}, set()
    for _, snaps in u.read_snapshots():
        for s in snaps:
            tm = s["tm"]; h = int(tm[8:10])
            if h not in u.SAMPLE_HOURS or tm[10:12] != "00":
                continue
            for row in u.parse_snapshot(s["body"]):
                if row["TM"] != tm:
                    continue
                v = u.snapshot_value(row, "UVI")
                key = (row["STN"], f"{tm[0:4]}-{tm[4:6]}-{tm[6:8]}")
                g = groups.setdefault(key, {})
                if h in g and g[h] != v:
                    conflicts.add(key + (h,))
                g[h] = v
    out = []
    for (stn, day), g in groups.items():
        vals = [v for h, v in g.items() if v is not None and (stn, day, h) not in conflicts]
        out.append((stn, day, max(vals) if len(vals) >= min_valid else None, len(vals)))
    out.sort(key=lambda r: (int(r[0]), r[1]))
    return out

if __name__ == "__main__":
    rows = build()
    p = os.path.join(HERE, "uvi_daily.csv")
    with open(p, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["station_id", "date", "uvi_max", "n_valid"]); w.writerows(rows)
    print(p, len(rows))
