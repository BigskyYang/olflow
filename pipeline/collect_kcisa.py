"""kcisa(문화공공데이터광장) API 수집기.

- 레이트리밋: IP당 5초 1건 → 모든 호출을 이 프로세스 하나에서 직렬로 5.5초 간격 호출
- 페이지 단위 체크포인트: data/interim/pages/{job}/{page:05d}.xml  (이미 있으면 건너뜀 → 이어받기)
- 순서: CPM_009(연계, 8p) → KSCperf(공연정보, 3p) → CPM_008(입출차 2025, ~2,412p)
- 진행 로그: data/interim/collect_log.txt
사용: python pipeline/collect_kcisa.py [job ...]
"""
import re, sys, time, math
from pathlib import Path
import requests

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "interim" / "pages"
LOG = ROOT / "data" / "interim" / "collect_log.txt"
INTERVAL = 6.0
ROWS = 1000

env = {}
for line in (ROOT / ".env").read_text(encoding="utf-8").splitlines():
    m = re.match(r"^([A-Z0-9_]+)=(.*)$", line.strip())
    if m:
        env[m.group(1)] = m.group(2).strip()

B = "https://api.kcisa.kr/openapi/"
JOBS = {
    "cpm009": (B + "API_CPM_009/request", "CULTURE_GO_KR_API_KEY7"),
    "kscperf": (B + "service/rest/meta/KSCperf", "CULTURE_GO_KR_API_KEY2"),
    "cpm008": (B + "API_CPM_008/request", "CULTURE_GO_KR_API_KEY1"),
}

_last = [0.0]


def log(msg):
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line, flush=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(line + "\n")


STATS = {"ok": 0, "r429": 0}


def call(url, key, page):
    # 실측: 한도가 공유(전역)로 보이며 간격과 무관하게 200/429가 번갈아 나옴 → 429면 짧게 재시도
    for attempt in range(60):
        wait = INTERVAL - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        try:
            r = requests.get(url, params={"serviceKey": key, "numOfRows": ROWS, "pageNo": page}, timeout=90)
        except Exception as e:
            log(f"  page {page} 예외 {e!r} (재시도 {attempt + 1})")
            time.sleep(20)
            continue
        if r.status_code == 200 and "<totalCount>" in r.text:
            STATS["ok"] += 1
            return r.text
        if r.status_code == 429:
            STATS["r429"] += 1
            continue
        log(f"  page {page} HTTP {r.status_code} {r.text[:80]!r} (재시도 {attempt + 1})")
        time.sleep(30)
    raise RuntimeError(f"page {page} 실패")


def run(job):
    url, keyname = JOBS[job]
    key = env[keyname]
    d = OUT / job
    d.mkdir(parents=True, exist_ok=True)
    first = d / "00001.xml"
    if not first.exists():
        first.write_text(call(url, key, 1), encoding="utf-8")
    total = int(re.search(r"<totalCount>(\d+)", first.read_text(encoding="utf-8")).group(1))
    pages = math.ceil(total / ROWS)
    log(f"[{job}] totalCount={total:,} pages={pages}")
    t0 = time.time()
    done_now = 0
    for p in range(2, pages + 1):
        f = d / f"{p:05d}.xml"
        if f.exists():
            continue
        f.write_text(call(url, key, p), encoding="utf-8")
        done_now += 1
        if p % 25 == 0 or p == pages:
            rate = (time.time() - t0) / max(done_now, 1)
            log(f"[{job}] {p}/{pages} (남은 예상 {(pages - p) * rate / 60:.0f}분, 누적 성공 {STATS['ok']} / 429 {STATS['r429']})")
    log(f"[{job}] 완료")


if __name__ == "__main__":
    jobs = sys.argv[1:] or ["cpm009", "kscperf", "cpm008"]
    for j in jobs:
        run(j)
    log("ALL DONE")
