"""출구 추천 기준 검토 (2026-12-01)
1) 빈도: 예보 파일 전체(검증+예정), 출발 시점 0/30/60분에서 규칙별 '화면 우선 출구 → 다른 출구로 바꿔 안내' 발생 비율
2) 정확도: 2025년 7월 표본 외 묶음에서 예보상 가장 빠른 출구(동2·북2·남2)가 실측으로도 가장 빠른가
   실측 대기 = 해당 시점 이후 그 출구로 나간 공연 관련 차량(표본 가중) ÷ 출구 처리속도(학습 구간 추정, 예보와 동일 값)
출력: analysis/out/gate_rank_check.json
"""
import sys, json, glob
from pathlib import Path
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "analysis"))
import exit_model as em  # noqa: E402

G = ["동2문", "북2문", "남2문"]
fc = [json.load(open(f, encoding="utf-8")) for f in glob.glob(str(ROOT / "web/public/data/forecast/*.json"))]


def gates(d, off):
    bins = [b for b in d["bins"] if b["t_min"] >= off]
    tot = sum(b["pred"] for b in bins) or 1
    rlo, rhi = sum(b["lo"] for b in bins) / tot, sum(b["hi"] for b in bins) / tot
    out = {}
    for g in d["gates"]:
        n = g["gate"].replace("출구", "")
        if n in G:
            o = next(x for x in g["depart_options"] if x["depart_offset_min"] == off)
            out[n] = (o["max_wait_min"], o["max_wait_min"] * rlo, o["max_wait_min"] * rhi)
    return out


freq = {}
for gap, sep in [(10, True), (10, False), (7, False), (5, False)]:
    trig = tot = 0.0
    for d in fc:
        for off in (0, 30, 60):
            gt = gates(d, off)
            if len(gt) < 3:
                continue
            tot += 1
            best = min(gt, key=lambda k: gt[k][0])
            for pri in G:
                if pri != best and gt[pri][0] - gt[best][0] >= gap and (not sep or gt[best][2] < gt[pri][1]):
                    trig += 1 / 3
    freq[f"gap>={gap}{'+interval' if sep else ''}"] = round(trig / tot * 100, 1)

p, ev, hr, clean = em.load()
mc = em.month_coverage(p)
p["w"] = (1 / p.entry_ts.dt.to_period("M").map(mc["cov"]).astype(float)).fillna(0)
b = em.make_bundles(ev, em.complete_days(p, mc))
te = b[(b.split == "test") & (~b.festival)]
sat = json.load(open(ROOT / "analysis/out/metrics.json", encoding="utf-8"))["sat_rate_per_min"]
byid = {d["event_id"]: d for d in fc}
rows = []
for _, r in te.iterrows():
    d = next((byid[e] for e in r.event_ids if e in byid), None)
    if d is None:
        continue
    q = em.event_cars(p, r)
    for off in (0, 30):
        t = r.t0 + pd.Timedelta(minutes=off)
        act = {g: q[(q.gate == g) & (q.exit_ts >= t)].w.sum() / sat[g] for g in G}
        gt = gates(d, off)
        pb, ab = min(gt, key=lambda k: gt[k][0]), min(act, key=act.get)
        rows.append({"off": off, "pred_best": pb, "act_best": ab, "hit": pb == ab, "regret_min": float(act[pb] - act[ab])})
R = pd.DataFrame(rows)
out = {"recommend_frequency_pct": freq,
       "july_oos_rank": {"n": int(len(R)), "hit_pct": round(float(R.hit.mean() * 100), 1),
                         "mean_regret_min": round(float(R.regret_min.mean()), 2),
                         "pred_best_counts": R.pred_best.value_counts().to_dict(),
                         "note": "실측 대기 계산에 예보와 같은 처리속도 추정치를 쓰므로, 출구별 '남은 차량 비율'의 순위 일치를 검증한 것"}}
(ROOT / "analysis/out/gate_rank_check.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
print(json.dumps(out, ensure_ascii=False, indent=1))
