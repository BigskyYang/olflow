"""수집된 XML 페이지 → parquet 변환.
사용: python pipeline/parse_pages.py [cpm009|kscperf|cpm008 ...]
cpm008은 수집 중에도 실행 가능(그때까지 받은 페이지만 변환, 표본 비율 출력).
"""
import re, sys, html
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
PAGES = ROOT / "data" / "interim" / "pages"
OUT = ROOT / "data" / "interim"

ITEM = re.compile(r"<item>(.*?)</item>", re.S)
FIELD = re.compile(r"<(\w+)>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</\1>", re.S)


def items(job):
    files = sorted((PAGES / job).glob("*.xml"))
    total = None
    for f in files:
        t = f.read_text(encoding="utf-8")
        if total is None:
            m = re.search(r"<totalCount>(\d+)", t)
            total = int(m.group(1)) if m else None
        for it in ITEM.findall(t):
            yield {k: html.unescape(v).strip() for k, v in FIELD.findall(it)}
    items.total = total


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def parse_cpm009():
    rows = []
    for d in items("cpm009"):
        m = re.match(r"공연명:(.*),공연관람객수:(\d*)", d.get("TITLE", ""), re.S)
        kv = dict(re.findall(r"(\S+?):([^,]*)", d.get("DESCRIPTION", "")))
        rows.append({
            "ts": pd.to_datetime(d.get("ISSUED_DATE")),
            "event_title": (m.group(1).strip() if m else "") or None,
            "audience": int(m.group(2)) if m and m.group(2) else 0,
            "parking_cnt": num(kv.get("주차대수")),
            "temp": num(kv.get("기온")),
            "wind": num(kv.get("풍향")),
            "rain": num(kv.get("강수량")),
            "humidity": num(kv.get("습도")),
            "holiday": (kv.get("휴일") or "").strip() or None,
            # '방문객'은 주차대수×3 추정치 → 의도적으로 저장하지 않음
        })
    df = pd.DataFrame(rows).drop_duplicates().sort_values("ts")
    df.to_parquet(OUT / "hourly_2025.parquet", index=False)
    print(f"cpm009: {len(df):,} rows (total {items.total}), 공연 있는 시간대 {df.event_title.notna().sum():,}")


def parse_kscperf():
    df = pd.DataFrame(list(items("kscperf")))
    df.to_parquet(OUT / "kscperf.parquet", index=False)
    print(f"kscperf: {len(df):,} rows (total {items.total}), cols={list(df.columns)}")


RX8 = re.compile(r"입구:([^,]*),\s*입차시간:([^,]*),\s*출구:([^,]*),\s*출차시간:(.*)")


def parse_cpm008():
    rows, bad = [], 0
    for d in items("cpm008"):
        m = RX8.match(d.get("DESCRIPTION", ""))
        if not m:
            bad += 1
            continue
        rows.append((d.get("LOCAL_ID"), m.group(1).strip(), m.group(2).strip(), m.group(3).strip(), m.group(4).strip()))
    df = pd.DataFrame(rows, columns=["local_id", "entry_gate", "entry_ts", "exit_gate", "exit_ts"])
    df["entry_ts"] = pd.to_datetime(df.entry_ts, errors="coerce")
    df["exit_ts"] = pd.to_datetime(df.exit_ts, errors="coerce")
    # 문화공공데이터광장 파일데이터(CSV)는 최신 100,000건만 담고 있어(2025-11-03~12-07) API 수집분에 합쳐 보완
    csv = ROOT / "data" / "raw" / "한국체육산업개발(주)_올림픽공원 2025 입출차정보(20261013).csv"
    if csv.exists():
        c = pd.read_csv(csv, encoding="utf-8-sig", usecols=["LOCAL_ID", "DESCRIPTION"])
        m = c.DESCRIPTION.str.extract(r"입구:([^,]*),\s*입차시간:([^,]*),\s*출구:([^,]*),\s*출차시간:(.*)")
        add = pd.DataFrame({"local_id": c.LOCAL_ID, "entry_gate": m[0].str.strip(), "entry_ts": pd.to_datetime(m[1].str.strip(), errors="coerce"),
                            "exit_gate": m[2].str.strip(), "exit_ts": pd.to_datetime(m[3].str.strip(), errors="coerce")})
        before = len(df)
        df = pd.concat([df, add], ignore_index=True)
        print(f"  + 파일데이터 CSV {len(add):,}건 병합")
    df = df.drop_duplicates("local_id")
    df.to_parquet(OUT / "parking_2025.parquet", index=False)
    frac = len(df) / items.total if items.total else float("nan")
    print(f"cpm008: {len(df):,} rows / total {items.total:,} → 표본비율 {frac:.3f}, 파싱실패 {bad}")


if __name__ == "__main__":
    for j in sys.argv[1:] or ["cpm009", "kscperf", "cpm008"]:
        {"cpm009": parse_cpm009, "kscperf": parse_kscperf, "cpm008": parse_cpm008}[j]()
