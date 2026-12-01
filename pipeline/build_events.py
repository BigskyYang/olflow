"""공연 회차(events) 테이블 생성: KOPIS 회차 + 기관 연계 데이터 관객 수 + 영문 공연명.

원천
- KOPIS(올림픽공원 FC001247 공연장별): 제목, 기간, 요일별 시작시각(dtguidance), 러닝타임, 장르
- CPM_009(연계, 2025 시간대별): 공연명 묶음 문자열, 공연관람객수(실측)
기관 공연정보 API(KSCperf)는 2024년에서 멈춰 2025년 이후 회차 정보가 없어 사용하지 않음.

출력: data/processed/events.parquet, data/processed/events_log.json
"""
import json, re
from datetime import datetime, timedelta, date
from pathlib import Path
import holidays
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
INT = ROOT / "data" / "interim"
OUT = ROOT / "data" / "processed"
OUT.mkdir(parents=True, exist_ok=True)

VENUE = {"FC001247-01": "KSPO_DOME", "FC001247-02": "TICKETLINK_ARENA", "FC001247-03": "OLYMPIC_HALL",
         "FC001247-04": "MUSE_LIVE", "FC001247-05": "WOORI_ART_HALL", "FC001247-06": "K_ART_HALL",
         "FC001247-07": "OUTDOOR_88", "FC001247-08": "OUTDOOR_LAKE"}
DAYS = {"월요일": 0, "화요일": 1, "수요일": 2, "목요일": 3, "금요일": 4, "토요일": 5, "일요일": 6}
KR_HOL = holidays.KR(years=[2024, 2025, 2026])
# 2026-12-01 확인: API 깊은 페이지 시간 초과로 일부 월 미수집, 8·9월은 원천이 65,534건으로 잘림(엑셀 행 제한 추정)
# → 원천이 온전한 3~7월 안에서 시간순 분할: 학습 3~6월, 검증 7월
TRAIN_END, TEST_END = date(2025, 6, 30), date(2025, 7, 31)


def parse_runtime(s):
    if not s:
        return None
    h = re.search(r"(\d+)\s*시간", s)
    m = re.search(r"(\d+)\s*분", s)
    v = (int(h.group(1)) * 60 if h else 0) + (int(m.group(1)) if m else 0)
    return v or None


def parse_guidance(g):
    """'금요일(19:00), 토요일 ~ 일요일(14:00,18:00), HOL(17:00)' → {weekday|'HOL': [times]}"""
    rules = {}
    for seg in re.finditer(r"([^()]+?)\(([^)]*)\)", g or ""):
        days, times = seg.group(1).strip(" ,"), re.findall(r"\d{1,2}:\d{2}", seg.group(2))
        if not times:
            continue
        if "HOL" in days:
            rules.setdefault("HOL", []).extend(times)
            continue
        rng = re.match(r"(\S+요일)\s*~\s*(\S+요일)", days)
        if rng:
            a, b = DAYS[rng.group(1)], DAYS[rng.group(2)]
            wd = list(range(a, b + 1)) if a <= b else list(range(a, 7)) + list(range(0, b + 1))
        else:
            wd = [DAYS[d] for d in re.findall(r"\S+요일", days) if d in DAYS]
        for w in wd:
            rules.setdefault(w, []).extend(times)
    return rules


def norm(s):
    return re.sub(r"[^0-9a-z가-힣]", "", str(s).lower())


def tokens(s):
    return [t for t in re.findall(r"[0-9a-z가-힣]+", str(s).lower()) if len(t) >= 2 and t not in {"2024", "2025", "2026", "in", "seoul", "서울", "the", "tour", "concert", "콘서트"}]


def presence(title, bundle):
    tk = tokens(title)
    if not tk:
        return 0.0
    b = norm(bundle)
    return sum(t in b for t in tk) / len(tk)


# ---------- 1) KOPIS 회차 전개 ----------
kp = pd.read_parquet(INT / "kopis_perf.parquet")
kp = kp[kp.hall_id.isin(VENUE)].copy()
rows, unparsed = [], []
for _, p in kp.iterrows():
    rules = parse_guidance(p.dtguidance)
    if not rules:
        unparsed.append(p.title)
        continue
    d0 = datetime.strptime(p["from"], "%Y.%m.%d").date()
    d1 = datetime.strptime(p["to"], "%Y.%m.%d").date()
    span = (d1 - d0).days + 1
    d = d0
    while d <= d1:
        times = rules.get("HOL") if (d in KR_HOL and "HOL" in rules) else rules.get(d.weekday())
        for t in sorted(set(times or [])):
            hh, mm = map(int, t.split(":"))
            rows.append({"mt20id": p.mt20id, "date": d, "title": p.title, "hall_id": p.hall_id,
                         "venue_code": VENUE[p.hall_id], "start_ts": datetime(d.year, d.month, d.day, hh, mm),
                         "runtime_min": parse_runtime(p.runtime), "genre_raw": p.genre, "run_days": span})
        d += timedelta(days=1)
ev = pd.DataFrame(rows)

halls = {h["id"]: h["seats"] for h in json.loads((INT / "kopis_halls.json").read_text(encoding="utf-8"))}
ev["seats"] = ev.hall_id.map(halls)


def genre(r):
    t = str(r.title).lower()
    if re.search(r"festival|페스티벌|페스타|fest\b", t):
        return "festival"
    g = str(r.genre_raw)
    if "뮤지컬" in g:
        return "musical"
    if "아동" in t or "어린이" in t or "키즈" in t:
        return "kids"
    if "대중음악" in g or "콘서트" in t or "concert" in t or "tour" in t or "live" in t:
        return "concert"
    return "other"


ev["genre"] = ev.apply(genre, axis=1)


# 러닝타임 결측 보정 1순위: 기관 공연정보(KSCperf, 2013~2024 이력)의 장소별 러닝타임 중앙값
def ksc_venue(s):
    s = str(s)
    for k, v in (("체조", "KSPO_DOME"), ("KSPO", "KSPO_DOME"), ("핸드볼", "TICKETLINK_ARENA"), ("티켓링크", "TICKETLINK_ARENA"),
                 ("뮤즈", "MUSE_LIVE"), ("올림픽홀", "OLYMPIC_HALL"), ("우리금융", "WOORI_ART_HALL"), ("아트홀", "K_ART_HALL"),
                 ("88잔디", "OUTDOOR_88"), ("수변", "OUTDOOR_LAKE")):
        if k in s:
            return v
    return None


ksc = pd.read_parquet(INT / "kscperf.parquet")
ksc["venue_code"] = ksc.spatial.map(ksc_venue)
ksc["rt"] = ksc.extent.map(lambda s: parse_runtime(s) if s and re.search(r"\d", s) else None)
ksc["rt"] = ksc.rt.where(ksc.rt.between(30, 300))  # '270분' 같은 정상 범위만
ksc_rt = ksc.dropna(subset=["venue_code", "rt"]).groupby("venue_code").rt.median()
miss0 = int(ev.runtime_min.isna().sum())
ev["runtime_source"] = np.where(ev.runtime_min.notna(), "kopis", None)
fill = ev.runtime_min.isna() & ev.venue_code.isin(ksc_rt.index)
ev.loc[fill, "runtime_min"] = ev.loc[fill, "venue_code"].map(ksc_rt)
ev.loc[fill, "runtime_source"] = "kscperf_venue_median"
# 2순위: KOPIS 내 같은 장소·장르 중앙값 → 장소 중앙값 → 전체 중앙값
for keys in (["venue_code", "genre"], ["venue_code"]):
    ev["runtime_min"] = ev.runtime_min.fillna(ev.groupby(keys).runtime_min.transform("median"))
ev["runtime_min"] = ev.runtime_min.fillna(ev.runtime_min.median()).round().astype(int)
ev["sched_end_ts"] = ev.start_ts + pd.to_timedelta(ev.runtime_min, unit="m")
ev["is_multi_day_festival"] = (ev.genre == "festival") & (ev.run_days > 1)

# ---------- 2) CPM_009 실측 관객 매칭 (2025) ----------
hr = pd.read_parquet(INT / "hourly_2025.parquet")
hr = hr[hr.event_title.notna()].copy()
hr["date"] = hr.ts.dt.date
ev["audience"] = np.nan
ev["audience_method"] = None
ev["in_cpm009"] = False
match_log = {"bundle_days": int(hr.date.nunique()), "bundle_days_matched": 0, "unmatched_bundles": []}
for d, g in hr.groupby("date"):
    cand = ev[ev.date == d]
    bundles = g.groupby("event_title").audience.max()
    any_match = False
    present = {}
    for bt, aud in bundles.items():
        hit = [i for i, r in cand.iterrows() if presence(r.title, bt) >= 0.5]
        for i in hit:
            present.setdefault(i, []).append((bt, aud, len(hit)))
        if hit:
            any_match = True
        else:
            match_log["unmatched_bundles"].append(f"{d} | {bt[:80]} | {aud}")
    match_log["bundle_days_matched"] += any_match
    for i, lst in present.items():
        ev.at[i, "in_cpm009"] = True
        single = [aud for bt, aud, n in lst if n == 1]
        if single:
            ev.at[i, "audience"] = max(single)
            ev.at[i, "audience_method"] = "cpm009_single"
        else:  # 묶음 합계를 좌석 비율로 배분
            bt, aud, n = max(lst, key=lambda x: x[1])
            members = [j for j in present if any(b == bt for b, _, _ in present[j])]
            seats = ev.loc[members, "seats"].sum() or 1
            ev.at[i, "audience"] = round(aud * ev.at[i, "seats"] / seats)
            ev.at[i, "audience_method"] = "cpm009_bundle_split"

# 같은 날 같은 공연 여러 회차: 일 단위 관객을 회차 수로 나눔
multi = ev[ev.audience.notna()].groupby(["mt20id", "date"]).start_ts.transform("count")
ev.loc[multi.index, "audience"] = (ev.loc[multi.index, "audience"] / multi).round()

# ---------- 3) split, 동시 행사, proxy ----------
ev["split"] = np.where(ev.date <= TRAIN_END, "train", np.where(ev.date <= TEST_END, "test", "future"))
ev.loc[ev.date < date(2025, 1, 1), "split"] = "pre2025"
ev.loc[(ev.date > TEST_END) & (ev.date <= date(2025, 12, 31)), "split"] = "late2025"  # 입출차 미수집 구간
ev = ev.sort_values("start_ts").reset_index(drop=True)
MAJOR = ev.seats >= 2000  # 주차 수요에 의미 있는 규모(KSPO DOME, 티켓링크 아레나, 올림픽홀, 88잔디마당)
ev["is_major"] = MAJOR
conc = []
for i, r in ev.iterrows():
    same = ev[(ev.date == r.date) & (ev.index != i) & (ev.venue_code != r.venue_code) & ev.is_major]
    conc.append(int(((same.start_ts - r.start_ts).abs() <= pd.Timedelta(hours=3)).sum()))
ev["concurrent_events"] = conc

tr = ev[(ev.split == "train") & ev.audience.notna() & (ev.seats > 0)]
occ = (tr.audience / tr.seats).clip(upper=1.2).groupby(tr.venue_code).median()
occ_all = float((tr.audience / tr.seats).clip(upper=1.2).median()) if len(tr) else 0.8
ev["audience_proxy"] = (ev.seats * ev.venue_code.map(occ).fillna(occ_all)).round().astype(int)

ev["event_id"] = ev.start_ts.dt.strftime("%Y%m%d-%H%M") + "-" + ev.venue_code

# 영문 제목: 기관 '영문 공연정보'(파일데이터)와 제목 토큰 자카드 유사도 ≥0.5로 매칭 → 영어 사이니지 장면에 사용
import html as _html
STOP = {"2024", "2025", "2026", "the", "in", "seoul", "tour", "concert", "live", "world"}


def _tk(s):
    return {t for t in re.findall(r"[0-9a-z]+", str(s).lower()) if len(t) >= 3 and t not in STOP}


en_csv = pd.read_csv(ROOT / "data" / "raw" / "한국체육산업개발주식회사_영문 공연정보_20260901.csv", encoding="cp949")
en_titles = [(_html.unescape(str(t)).strip(), _tk(_html.unescape(str(t)))) for t in en_csv["공연제목"]]
_cache = {}


def _match_en(title):
    if title in _cache:
        return _cache[title]
    a = _tk(title)
    best, sc = None, 0.0
    for t, b in en_titles:
        if a and b:
            s = len(a & b) / len(a | b)
            if s > sc:
                best, sc = t, s
    _cache[title] = best if sc >= 0.5 else None
    return _cache[title]


ev["title_en"] = ev.title.map(_match_en)
ev["source"] = np.where(ev.in_cpm009, "kopis+cpm009", "kopis")
cols = ["event_id", "date", "title", "title_en", "venue_code", "start_ts", "runtime_min", "sched_end_ts",
        "audience", "audience_method", "audience_proxy", "seats", "genre", "is_multi_day_festival",
        "concurrent_events", "is_major", "source", "split", "mt20id"]
ev = ev[cols].drop_duplicates("event_id")
ev.to_parquet(OUT / "events.parquet", index=False)

log = {
    "kopis_performances": int(len(kp)), "unparsed_guidance": unparsed,
    "runtime_missing_instances": miss0, "runtime_filled_by_kscperf": int(fill.sum()),
    "kscperf_runtime_median_by_venue": {k: float(v) for k, v in ksc_rt.items()},
    "kscperf_rows_with_runtime": int(ksc.rt.notna().sum()),
    "instances": int(len(ev)), "by_split": ev.split.value_counts().to_dict(),
    "by_venue": ev.venue_code.value_counts().to_dict(),
    "audience_known_2025": int(ev.audience.notna().sum()),
    "audience_method": ev.audience_method.value_counts().to_dict(),
    "occupancy_train_median_by_venue": {k: round(float(v), 3) for k, v in occ.items()},
    "concurrent_instances": int((ev.concurrent_events > 0).sum()),
    "title_en_matched_major_shows": f"{ev[ev.is_major].drop_duplicates('mt20id').title_en.notna().sum()}/{ev[ev.is_major].mt20id.nunique()}",
    "multi_day_festival_instances": int(ev.is_multi_day_festival.sum()),
    **{k: v for k, v in match_log.items() if k != "unmatched_bundles"},
    "unmatched_bundles_sample": match_log["unmatched_bundles"][:40],
    "unmatched_bundles_count": len(match_log["unmatched_bundles"]),
}
(OUT / "events_log.json").write_text(json.dumps(log, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
print(json.dumps({k: v for k, v in log.items() if k != "unmatched_bundles_sample"}, ensure_ascii=False, indent=1, default=str))
