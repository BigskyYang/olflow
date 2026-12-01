"""공연 퇴장 곡선·출구 처리 속도·예측·표본 외 검증·출발 분산 모의실험. `--export`로 웹 예보 파일 생성.

입력
- data/interim/parking_2025.parquet (entry_gate, entry_ts, exit_gate, exit_ts) — 수집된 만큼(월 단위 완결 여부 자동 판정)
- data/processed/events.parquet
- data/interim/hourly_2025.parquet (기상)
출력
- analysis/out/metrics.json, analysis/out/*.png
- web/public/data/forecast/{event_id}.json, web/public/data/events_index.json
원칙
- t=0 = 묶음 내 가장 늦은 sched_end (예정 종료). 별도 종료 보정 없음.
- 점유율·게이트 비율·포화율·예측구간·배경 기준선은 train 구간에서만 추정.
- '방문객'(주차×3 추정치)은 사용하지 않음.
"""
import json, math, re, sys
from pathlib import Path
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "analysis" / "out"
OUT.mkdir(parents=True, exist_ok=True)
WEB = ROOT / "web" / "public" / "data"
BIN = 15
T_MIN, T_MAX = -60, 180            # 예측 창(분)
BINS = list(range(T_MIN, T_MAX, BIN))
GATES_MAIN = ["동2문", "북2문", "남2문", "서2문", "남4문", "남3문", "서1문"]
rng = np.random.default_rng(42)


def gate_of(s):
    m = re.match(r"(\S+?문)", str(s))
    return m.group(1) if m else "기타"


# ---------------------------------------------------------------- load
def load():
    p = pd.read_parquet(ROOT / "data/interim/parking_2025.parquet")
    n0 = len(p)
    p = p.dropna(subset=["entry_ts", "exit_ts"])
    p = p[(p.exit_ts > p.entry_ts)]
    p = p.drop_duplicates(["entry_gate", "entry_ts", "exit_gate", "exit_ts"])
    p["gate"] = p.exit_gate.map(gate_of)
    clean = {"raw": n0, "after_clean": len(p)}
    ev = pd.read_parquet(ROOT / "data/processed/events.parquet")
    hr = pd.read_parquet(ROOT / "data/interim/hourly_2025.parquet")
    return p, ev, hr, clean


MIN_COVER = 0.25      # 수집 비율이 이보다 낮은 월은 잡음이 커서 제외
TRUNC_ROWS = 65534    # 원천 월 블록이 정확히 이 건수면 엑셀 행 제한으로 잘린 것으로 판단(8·9월 확인)


def month_coverage(p):
    """표본 보정 근거: LOCAL_ID는 입차월별로 연속 번호 블록(빈 번호 없음)으로 부여되어 있다.
    월 블록의 [최소 ID, 최대 ID] 구간 길이 = 그 달 원천 건수, 수집 건수 ÷ 구간 길이 = 수집 비율.
    페이지가 블록 안에서 ID를 고르게 섞어 내려주므로 수집분은 그 달의 균등 표본으로 보고 가중치 1/비율을 준다.
    구간 길이가 정확히 65,534건이고 빈 번호가 없는 달은 원천이 잘린 달(truncated)로 표시해 분석에서 제외한다."""
    q = p.assign(id=p.local_id.str.extract(r"(\d+)$")[0].astype(int), m=p.entry_ts.dt.to_period("M"))
    g = q.groupby("m").id.agg(["min", "max", "count"]).sort_values("min")
    # 인접 월 사이에 아직 받지 못한 ID 구간이 있으면 어느 달 몫인지 모르므로 두 달을 한 블록으로 합쳐 같은 비율을 쓴다
    blocks, b = [], 0
    prev_max = None
    for m, r in g.iterrows():
        if prev_max is not None and r["min"] - prev_max == 1:
            b += 1          # 빈틈 없이 이어지면 새 블록(월 경계 확정)
        blocks.append(b)    # 빈틈이 있으면 이전 달과 같은 블록(경계 불명)
        prev_max = r["max"]
    g["block"] = blocks
    agg = g.groupby("block").agg(bmin=("min", "min"), bmax=("max", "max"), bcount=("count", "sum"))
    g = g.join(agg, on="block")
    g["span"] = g["max"] - g["min"] + 1
    g["block_span"] = g["bmax"] - g["bmin"] + 1
    g["cov"] = (g["bcount"] / g["block_span"]).clip(upper=1.0)
    # 월 ID 구간이 65,534건 안팎(엑셀 행 제한)이면 원천 잘림으로 판단 (8월 65,534 · 9월 65,533 확인)
    g["truncated"] = g["span"].between(TRUNC_ROWS - 3, TRUNC_ROWS + 2)
    return g.sort_index()


def complete_days(p, mc):
    """분석에 쓸 날짜: 입차월 수집 비율 ≥ MIN_COVER이고 원천이 잘리지 않은 달의 날짜."""
    ok_m = mc[(mc["cov"] >= MIN_COVER) & (~mc["truncated"])].index
    return set(p[p.exit_ts.dt.to_period("M").isin(ok_m)].exit_ts.dt.date.unique())


def daytype(d, hol):
    d = pd.Timestamp(d)
    if d.date() in hol or d.weekday() >= 5:
        return "weekend"
    return "weekday"


# ---------------------------------------------------------------- bundles
def make_bundles(ev, days_ok):
    m = ev[ev.is_major & ev.date.isin(days_ok)].copy()
    out = []
    for d, g in m.groupby("date"):
        g = g.sort_values("sched_end_ts")
        cluster, cur = [], [g.iloc[0]]
        for _, r in g.iloc[1:].iterrows():
            if (r.sched_end_ts - cur[-1].sched_end_ts) > pd.Timedelta(hours=3):
                cluster.append(cur); cur = [r]
            else:
                cur.append(r)
        cluster.append(cur)
        for c in cluster:
            c = pd.DataFrame(c)
            aud = c.audience.sum(min_count=1)
            out.append({
                "bundle_id": f"{d:%Y%m%d}-{c.sched_end_ts.max():%H%M}",
                "date": d, "t0": c.sched_end_ts.max(), "first_start": c.start_ts.min(), "last_start": c.start_ts.max(),
                "event_ids": list(c.event_id), "venues": list(c.venue_code),
                "main_venue": c.loc[c.seats.idxmax(), "venue_code"],
                "n_events": len(c), "end_spread_min": (c.sched_end_ts.max() - c.sched_end_ts.min()).total_seconds() / 60,
                "audience": aud if not math.isnan(aud) else None,
                "audience_proxy": float(c.audience_proxy.sum()),
                "genre": c.genre.mode().iloc[0], "festival": bool(c.is_multi_day_festival.any()),
                "split": c.split.iloc[0],
            })
    return pd.DataFrame(out)


def event_cars(p, b):
    """공연 관련 차량: 입차 [first_start-4h, last_start+1h], 출차 [t0-1h, t0+3h]"""
    q = p[(p.entry_ts >= b.first_start - pd.Timedelta(hours=4)) & (p.entry_ts <= b.last_start + pd.Timedelta(hours=1)) &
          (p.exit_ts >= b.t0 - pd.Timedelta(hours=1)) & (p.exit_ts < b.t0 + pd.Timedelta(hours=3))]
    return q


def binned(q, t0):
    t = (q.exit_ts - t0).dt.total_seconds() / 60
    idx = np.floor((t - T_MIN) / BIN).astype(int)
    ok = (idx >= 0) & (idx < len(BINS))
    w = q["w"].values[ok.values] if "w" in q else None  # 표본 보정 가중치(1/f_d)
    v = np.bincount(idx[ok], weights=w, minlength=len(BINS))
    return v.astype(float)


def background(p, b, quiet_days, hol):
    """같은 요일유형의 무공연일에 '같은 시계 시각' 창을 적용한 평균 출차(배경)."""
    dt = daytype(b.date, hol)
    days = [d for d in quiet_days if daytype(d, hol) == dt]
    if not days:
        return np.zeros(len(BINS))
    acc = []
    for d in days[:40]:
        shift = pd.Timestamp(d) - pd.Timestamp(b.date)
        bb = b.copy()
        for k in ("t0", "first_start", "last_start"):
            bb[k] = b[k] + shift
        acc.append(binned(event_cars(p, bb), bb.t0))
    return np.mean(acc, axis=0)


# ---------------------------------------------------------------- saturation
def saturation(p, bundles):
    """게이트별 포화 처리율: 공연 후 분당 출차의 5분 이동평균이 해당 묶음·게이트 최대의 80% 이상인
    연속 구간(≥10분)의 평균. 관객 상위 1/3 묶음(train)만 사용, 게이트별 중앙값."""
    big = bundles[(bundles.split == "train")]
    big = big[big.audience.fillna(0) >= big.audience.fillna(0).quantile(0.5)]
    rates = {}
    for _, b in big.iterrows():
        q = p[(p.exit_ts >= b.t0) & (p.exit_ts < b.t0 + pd.Timedelta(hours=2))]
        for g, gq in q.groupby("gate"):
            m = ((gq.exit_ts - b.t0).dt.total_seconds() // 60).astype(int)
            per_min = np.bincount(m, weights=gq["w"].values if "w" in gq else None, minlength=120)[:120].astype(float)
            roll = pd.Series(per_min).rolling(5, center=True).mean()
            if roll.max() < 1:
                continue
            hi = (roll >= 0.8 * roll.max()).astype(int)
            runs = (hi.diff() != 0).cumsum()
            seg = hi.groupby(runs).agg(["sum", "size", "first"])
            seg = seg[(seg["first"] == 1) & (seg["size"] >= 5)]
            if seg.empty:
                continue
            mask = runs.isin(seg.index) & (hi == 1)
            rates.setdefault(g, []).append(float(per_min[mask.values].mean()))
    return {g: round(float(np.median(v)), 2) for g, v in rates.items() if len(v) >= 2}


# ---------------------------------------------------------------- main
def main():
    p, ev, hr, clean = load()
    import holidays
    hol = set(holidays.KR(years=[2025]).keys())
    mc = month_coverage(p)
    em = p.entry_ts.dt.to_period("M")
    cov_r = em.map(mc["cov"]).astype(float)
    bad = em.map(mc["truncated"]).fillna(True).astype(bool) | cov_r.lt(MIN_COVER).fillna(True)
    p["w"] = (1.0 / cov_r).where(~bad, 0.0).fillna(0.0)
    days_ok = complete_days(p, mc)
    bundles = make_bundles(ev, days_ok)
    event_days = set(ev[ev.is_major].date.unique())
    quiet_train = sorted(d for d in days_ok if d not in event_days and d <= pd.Timestamp("2025-06-30").date())
    quiet_all = sorted(d for d in days_ok if d not in event_days)

    # 학습/검증 표본(페스티벌 제외)
    use = bundles[~bundles.festival].copy()
    log = {"clean": clean,
           "month_blocks": {str(k): {"id_span": int(r.span), "block": int(r.block), "block_span": int(r.block_span),
                                     "collected": int(r["count"]), "coverage": round(float(r["cov"]), 3),
                                     "truncated_source": bool(r.truncated)} for k, r in mc.iterrows()},
           "days_used": len(days_ok), "bundles_total": len(bundles),
           "bundles_festival_excluded": int(bundles.festival.sum()),
           "bundles_by_split": use.split.value_counts().to_dict(),
           "bundles_multi_event": int((use.n_events > 1).sum())}

    # 곡선 추출
    rec = []
    for _, b in use.iterrows():
        q = event_cars(p, b)
        actual = binned(q, b.t0)
        bg = background(p, b, quiet_train if b.split == "train" else quiet_train, hol)
        ev_part = np.clip(actual - bg, 0, None)
        gate_share = q[q.exit_ts >= b.t0].gate.value_counts(normalize=True).to_dict()
        rec.append({**b.to_dict(), "actual": actual, "bg": bg, "ev_part": ev_part, "gate_share": gate_share,
                    "ev_cars": float(ev_part.sum())})
    R = pd.DataFrame(rec)
    tr = R[R.split == "train"]
    te = R[R.split == "test"]
    log["bundles_with_curves"] = {"train": len(tr), "test": len(te)}
    if len(tr) < 5:
        print(json.dumps(log, ensure_ascii=False, default=str, indent=1))
        print("학습 묶음이 부족합니다. 수집 진행 후 다시 실행하세요.")
        return

    # 장소별 정규화 곡선 & 관객당 차량
    norm_curve, cars_per_aud = {}, {}
    for v, g in tr.groupby("main_venue"):
        tot = np.stack(g.ev_part.values)
        s = tot.sum(axis=1, keepdims=True); s[s == 0] = 1
        norm_curve[v] = (tot / s).mean(axis=0)
        a = g.audience.fillna(g.audience_proxy)
        cars_per_aud[v] = float(np.median(g.ev_cars / a.clip(lower=1)))
    glob_curve = np.mean(list(norm_curve.values()), axis=0)
    glob_cpa = float(np.median(list(cars_per_aud.values())))
    gate_share = {}
    for v, g in tr.groupby("main_venue"):
        acc = {}
        for d in g.gate_share:
            for k, x in d.items():
                acc[k] = acc.get(k, 0) + x
        tot = sum(acc.values()) or 1
        gate_share[v] = {k: round(x / tot, 3) for k, x in sorted(acc.items(), key=lambda kv: -kv[1]) if x / tot >= 0.03}
    sat = saturation(p, R)

    def base3(row, aud):
        v = row.main_venue
        c = norm_curve.get(v, glob_curve)
        return row.bg + c * cars_per_aud.get(v, glob_cpa) * aud

    def base1(row):
        return row.bg + np.mean(np.stack(tr.ev_part.values), axis=0)  # 요일·시간 배경 + 평균 공연 기여(장소·규모 무시)

    # LightGBM (특징: 장소, 관객, 장르, 요일유형, t, 월, 시작시각, 기상, 동시행사)
    import lightgbm as lgb
    wx = hr.set_index("ts")[["temp", "rain"]]

    def feats(row, aud, with_event=True):
        h = wx.reindex([row.t0.floor("h")]).iloc[0]
        rows = []
        for i, t in enumerate(BINS):
            f = {"t": t, "dow": row.t0.weekday(), "month": row.t0.month, "hour_end": row.t0.hour + row.t0.minute / 60,
                 "temp": h.temp, "rain": 0 if pd.isna(h.rain) else h.rain, "bg": row.bg[i]}
            if with_event:
                f.update({"aud": aud, "venue": row.main_venue, "n_events": row.n_events,
                          "end_spread": row.end_spread_min, "genre": row.genre})
            rows.append(f)
        return pd.DataFrame(rows)

    def fit(with_event):
        X = pd.concat([feats(r, r.audience if pd.notna(r.audience) else r.audience_proxy, with_event) for _, r in tr.iterrows()])
        y = np.concatenate(tr.actual.values)
        cats = {"venue": sorted(tr.main_venue.unique()), "genre": sorted(tr.genre.unique())}
        for c in ("venue", "genre"):
            if c in X:
                X[c] = pd.Categorical(X[c], categories=cats[c])
        mdl = lgb.LGBMRegressor(n_estimators=300, learning_rate=0.05, num_leaves=15, min_child_samples=10, verbose=-1)
        mdl.fit(X, y)
        return mdl, X.columns

    m_ev, cols_ev = fit(True)
    m_no, cols_no = fit(False)

    def pred_lgb(mdl, cols, row, aud, with_event):
        X = feats(row, aud, with_event)
        cats = {"venue": sorted(tr.main_venue.unique()), "genre": sorted(tr.genre.unique())}
        for c in ("venue", "genre"):
            if c in X:
                X[c] = pd.Categorical(X[c], categories=cats[c])
        return np.clip(mdl.predict(X[cols]), 0, None)

    # 예측구간: train 잔차(base3) 분위수 (t별)
    res = np.stack([r.actual - base3(r, r.audience if pd.notna(r.audience) else r.audience_proxy) for _, r in tr.iterrows()])
    q_lo, q_hi = np.quantile(res, 0.1, axis=0), np.quantile(res, 0.9, axis=0)

    def clear_time(curve_ev):
        c = np.cumsum(np.clip(curve_ev, 0, None));
        if c[-1] <= 0:
            return float("nan")
        i = int(np.argmax(c >= 0.95 * c[-1]))
        return BINS[i] + BIN

    def evaluate(df, use_proxy):
        out = {"base1": [], "base3": [], "lgbm": [], "lgbm_noevent": []}
        for _, r in df.iterrows():
            aud = r.audience_proxy if use_proxy or pd.isna(r.audience) else r.audience
            preds = {"base1": base1(r), "base3": base3(r, aud),
                     "lgbm": pred_lgb(m_ev, cols_ev, r, aud, True), "lgbm_noevent": pred_lgb(m_no, cols_no, r, aud, False)}
            for k, pr in preds.items():
                pk_a, pk_p = r.actual.max(), pr.max()
                out[k].append({"peak_ape": abs(pk_p - pk_a) / max(pk_a, 1), "clear_err": abs(clear_time(pr - r.bg) - clear_time(r.actual - r.bg)),
                               "mae": float(np.mean(np.abs(pr - r.actual)))})
        summ = {}
        for k, v in out.items():
            d = pd.DataFrame(v)
            summ[k] = {"peak_mape": round(float(d.peak_ape.mean()) * 100, 1), "clear_err_min": round(float(d.clear_err.mean()), 1),
                       "curve_mae": round(float(d.mae.mean()), 1)}
        # 부트스트랩: base3 vs lgbm peak APE 차이
        a, b_ = pd.DataFrame(out["base3"]).peak_ape.values, pd.DataFrame(out["lgbm"]).peak_ape.values
        if len(a) >= 5:
            diffs = [np.mean((b_ - a)[rng.integers(0, len(a), len(a))]) for _ in range(2000)]
            summ["lgbm_minus_base3_peak_ape_ci95"] = [round(float(np.quantile(diffs, .025)) * 100, 1), round(float(np.quantile(diffs, .975)) * 100, 1)]
        return summ, out

    n_rows = int(clean["after_clean"])
    # [R1 F-06] 출구 간 이동 가능성: 입차 문과 다른 문으로 출차한 비율(동2·북2·남2)
    pg = p.assign(eg=p.entry_gate.map(gate_of))
    pg = pg[pg.eg.isin(["동2문", "북2문", "남2문"])]
    switch = {g: round(float((d.gate != g).mean()), 3) for g, d in pg.groupby("eg")}
    # 허브 문제 제기용 근거: 공연 기인 출차가 가장 많은 15분 구간의 시점과 규모(학습 묶음 중앙값)
    i0 = BINS.index(0)
    pk_t = [BINS[i0 + int(np.argmax(r.ev_part[i0:]))] + BIN // 2 for _, r in tr.iterrows() if r.ev_part[i0:].sum() > 0]
    pk_n = [float(r.ev_part[i0:].max()) for _, r in tr.iterrows() if r.ev_part[i0:].sum() > 0]
    peak_t = int(round(np.median(pk_t) / 5) * 5) if pk_t else None
    peak_n = int(round(np.median(pk_n), -1)) if pk_n else None
    metrics = {"data_summary": {"text": f"입출차 2025 {n_rows:,}건(정제 후) · 공연 묶음 학습 {len(tr)}·검증 {len(te)}회 · 시간순 표본 외 검증",
                                "peak_text": (f"공연 차량 출차는 예정 종료 약 {peak_t}분 뒤 가장 많아요 (15분에 약 {peak_n}대)" if peak_t is not None else None),
                                "peak_after_end_min": peak_t, "peak_15min_cars": peak_n,
                                "rows": n_rows, "train_bundles": len(tr), "test_bundles": len(te)},
               "gate_switch_share": switch,
               "log": log, "sat_rate_per_min": sat, "gate_share": gate_share, "cars_per_audience": {k: round(v, 3) for k, v in cars_per_aud.items()}}
    if len(te):
        metrics["test_proxy"], _ = evaluate(te, True)
        metrics["out_of_sample"] = metrics["test_proxy"]  # 웹(/about)이 읽는 키
        metrics["test_actual_audience_ref"], _ = evaluate(te, False)
    metrics["train_in_sample_ref"], _ = evaluate(tr, False)
    best = "base3"
    if len(te) and metrics["test_proxy"]["lgbm"]["peak_mape"] < metrics["test_proxy"]["base3"]["peak_mape"]:
        ci = metrics["test_proxy"].get("lgbm_minus_base3_peak_ape_ci95", [0, 0])
        best = "lgbm" if ci[1] < 0 else "base3"
    metrics["service_model"] = best

    # 넛지 시뮬레이션 (train+test 묶음): 종료 후 공연 차량이 가장 몰리는 30분 구간에서
    # x%가 출발을 30분 늦춘다고 가정(다음 30분에 고르게 이동) → 전체 출차(배경 포함)의 피크 15분 감소율
    sims = {}
    i0 = BINS.index(0)
    for x in (10, 20, 30):
        red_peak = []
        for _, r in R[R.split.isin(["train", "test"])].iterrows():  # [최종검토] 원천이 온전한 3~7월 묶음만
            e = r.ev_part.copy()
            seg = e[i0:]
            if seg.sum() <= 0 or len(seg) < 4:
                continue
            k = i0 + int(np.argmax(seg[:-3] + seg[1:-2]))  # 가장 몰리는 30분(2개 구간) 시작
            moved = e[k:k + 2] * x / 100
            e2 = e.copy()
            e2[k:k + 2] -= moved
            e2[k + 2:k + 4] += moved.sum() / 2
            red_peak.append(1 - (r.bg + e2).max() / max((r.bg + e).max(), 1))
        sims[f"{x}%"] = {"peak_15min_reduction_pct": round(float(np.mean(red_peak)) * 100, 1),
                         "peak_15min_reduction_pct_median": round(float(np.median(red_peak)) * 100, 1),
                         "n_bundles": len(red_peak)}
    metrics["nudge_simulation"] = sims
    (OUT / "metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    if "--export" in sys.argv:
        (WEB / "metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    print(json.dumps(metrics, ensure_ascii=False, indent=1, default=str))

    # ---------------- 예보 JSON 생성 (test + future)
    if "--export" in sys.argv:
        export(R, ev, bundles, base3, q_lo, q_hi, sat, gate_share, p, quiet_all, hol, best, m_ev, cols_ev, pred_lgb)


def export(R, ev, bundles, base3, q_lo, q_hi, sat, gate_share, p, quiet_all, hol, best, m_ev, cols_ev, pred_lgb):
    fdir = WEB / "forecast"
    fdir.mkdir(parents=True, exist_ok=True)
    for f in fdir.glob("*.json"):
        f.unlink()
    index = []
    srcs = ["한국체육산업개발(주) 올림픽공원 입출차정보 2025", "한국체육산업개발(주) 차량입출차·공연·날씨 연계 데이터",
            "KOPIS 공연예술통합전산망 (출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr))"]
    # 과거 같은 장소 실측 완료시간 중앙값
    obs_clear = {}
    for v, g in R[R.split == "train"].groupby("main_venue"):
        vals = []
        for _, r in g.iterrows():
            c = np.cumsum(r.ev_part[BINS.index(0):])
            if c[-1] > 0:
                vals.append((int(np.argmax(c >= .95 * c[-1])) + 1) * BIN)
        obs_clear[v] = int(np.median(vals)) if vals else None

    def write(row, ev_rows, actual=None, oos=False):
        aud = row.audience_proxy
        # [R1 F-04] 서비스 모델 선택 결과를 실제 예보에도 적용
        pred = pred_lgb(m_ev, cols_ev, row, aud, True) if best == "lgbm" else base3(row, aud)
        bg = row.bg
        evp = np.clip(pred - bg, 0, None)
        # [R1 F-07] bg(공원 일반 차량 배경)를 bins에 함께 내보내 웹이 '공연 차량'을 같은 정의(pred-bg)로 계산하게 함
        bins = [{"t_min": t, "pred": round(float(pred[i]), 1), "lo": round(float(max(pred[i] + q_lo[i], 0)), 1),
                 "hi": round(float(pred[i] + q_hi[i]), 1), "bg": round(float(bg[i]), 1),
                 **({"actual": float(actual[i])} if actual is not None else {})}
                for i, t in enumerate(BINS)]
        shares = gate_share.get(row.main_venue) or {}
        gates = []
        for g, s in shares.items():
            if g not in sat:
                continue
            opts = []
            for off in (0, 30, 60):
                rem = float(evp[BINS.index(off):].sum()) * s
                opts.append({"depart_offset_min": off, "remaining_cars": int(round(rem)), "max_wait_min": int(math.ceil(rem / sat[g]))})
            gates.append({"gate": g + "출구", "share": s, "sat_rate_per_min": sat[g], "depart_options": opts})
        for _, e in ev_rows.iterrows():
            e = e.copy()
            e["title_en"] = None if (e.get("title_en") is None or (isinstance(e.get("title_en"), float) and math.isnan(e["title_en"]))) else e["title_en"]
            doc = {"event_id": e.event_id, "mock": False, "title": e.title, "title_en": e.title_en, "venue_code": e.venue_code,
                   "sched_end_ts": row.t0.tz_localize("Asia/Seoul").isoformat(), "out_of_sample": oos,
                   "concurrent_warning": bool(row.n_events > 1), "audience_used": int(aud), "audience_source": "proxy",
                   "bins": bins, "gates": gates, "observed_clear_min_median": obs_clear.get(row.main_venue),
                   "model": {"name": "lgbm" if best == "lgbm" else "baseline3", "version": pd.Timestamp.now().strftime("%Y-%m-%d")}, "sources": srcs}
            (fdir / f"{e.event_id}.json").write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
            index.append({"event_id": e.event_id, "mock": False, "title": e.title, "title_en": e.title_en, "date": str(e.date),
                          "venue_code": e.venue_code, "sched_end_ts": doc["sched_end_ts"], "split": e.split,
                          "concurrent_warning": doc["concurrent_warning"]})

    evi = ev.set_index("event_id")
    for _, r in R[R.split == "test"].iterrows():
        write(r, evi.loc[r.event_ids].reset_index(), actual=r.actual, oos=True)
    # 미래: 배경은 전체 무공연일 기준
    fut = make_bundles(ev[ev.split == "future"].assign(), set(ev[ev.split == "future"].date))
    for _, b in fut.iterrows():
        if b.festival:
            continue
        b = b.copy()
        # 미래 날짜는 입출차가 없으므로 같은 요일유형·시계 시각의 2025 무공연일 평균 사용
        ref = pd.Timestamp(b.date)
        same = [d for d in quiet_all if daytype(d, hol) == daytype(b.date, hol)]
        acc = []
        for d in same[:40]:
            shift = pd.Timestamp(d) - ref
            bb = b.copy()
            for k in ("t0", "first_start", "last_start"):
                bb[k] = b[k] + shift
            acc.append(binned(event_cars(p, bb), bb.t0))
        b["bg"] = np.mean(acc, axis=0) if acc else np.zeros(len(BINS))
        write(b, evi.loc[b.event_ids].reset_index())
    index.sort(key=lambda x: x["sched_end_ts"])
    (WEB / "events_index.json").write_text(json.dumps(index, ensure_ascii=False, indent=0), encoding="utf-8")
    print("exported", len(index), "events")


if __name__ == "__main__":
    main()
