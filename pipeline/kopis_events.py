"""KOPIS에서 올림픽공원(FC001247) 공연장별 2024-07 ~ 2026-12 공연 목록·상세 수집.
기관 공연정보 API에는 2025년 이후 공연이 없어(2024년에서 멈춤) 장소·시작시각·러닝타임을 KOPIS로 보완.
출력: data/interim/kopis_halls.json, data/interim/kopis_perf.parquet
출처 표기 의무: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr)
"""
import html
import re, json, time, calendar
from pathlib import Path
import requests
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "interim"
env = {}
for line in (ROOT / ".env").read_text(encoding="utf-8").splitlines():
    m = re.match(r"^([A-Z0-9_]+)=(.*)$", line.strip())
    if m:
        env[m.group(1)] = m.group(2).strip()
KEY = env["KOPIS_API_KEY"]
H = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124"}
B = "http://www.kopis.or.kr/openApi/restful/"


def get(path, **params):
    for a in range(5):
        try:
            r = requests.get(B + path, params={"service": KEY, **params}, headers=H, timeout=40)
            if r.status_code == 200:
                time.sleep(0.25)
                return r.text
        except Exception:
            pass
        time.sleep(3 * (a + 1))
    raise RuntimeError(path)


def dbs(xml):
    return [dict((k, v.strip()) for k, v in re.findall(r"<(\w+)>([^<]*)</\1>", d)) for d in re.findall(r"<db>(.*?)</db>", xml, re.S)]


fac = get("prfplc/FC001247")
halls = [dict(re.findall(r"<(\w+)>([^<]*)</\1>", x)) for x in re.findall(r"<mt13>(.*?)</mt13>", fac, re.S)]
halls = [{"id": h["mt13id"], "name": h["prfplcnm"], "seats": int(h["seatscale"].replace(",", "") or 0)} for h in halls]
(OUT / "kopis_halls.json").write_text(json.dumps(halls, ensure_ascii=False, indent=1), encoding="utf-8")
print("halls:", [(h["id"], h["name"], h["seats"]) for h in halls])

ids = {}
for y in (2024, 2025, 2026):
    for mth in range(1, 13):
        if (y, mth) < (2024, 7):
            continue
        last = calendar.monthrange(y, mth)[1]
        for h in halls:
            page = 1
            while True:
                rows = dbs(get("pblprfr", stdate=f"{y}{mth:02d}01", eddate=f"{y}{mth:02d}{last}",
                               cpage=page, rows=100, prfplccd=h["id"]))
                for d in rows:
                    ids[d["mt20id"]] = h["id"]
                if len(rows) < 100:
                    break
                page += 1
    print(y, "누적 공연 수", len(ids))

recs = []
for i, (pid, hall) in enumerate(ids.items()):
    d = dbs(get(f"pblprfr/{pid}"))
    if not d:
        continue
    d = d[0]
    recs.append({
        "mt20id": pid, "hall_id": hall, "title": html.unescape(d.get("prfnm") or ""), "from": d.get("prfpdfrom"), "to": d.get("prfpdto"),
        "fcltynm": d.get("fcltynm"), "runtime": d.get("prfruntime"), "dtguidance": d.get("dtguidance"),
        "genre": d.get("genrenm"), "state": d.get("prfstate"), "cast": d.get("prfcast"),
    })
    if i % 50 == 0:
        print("detail", i, "/", len(ids))
df = pd.DataFrame(recs)
df.to_parquet(OUT / "kopis_perf.parquet", index=False)
print("kopis_perf:", len(df), df.hall_id.value_counts().to_dict())
