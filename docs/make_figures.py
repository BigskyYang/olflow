"""기획서 그림 1~4 생성 → docs/figures/fig{1..4}.png"""
import json, glob
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "figures"
OUT.mkdir(parents=True, exist_ok=True)
SHOT = ROOT / "docs" / "figures" / "src"
plt.rcParams["font.family"] = "Malgun Gothic"
plt.rcParams["axes.unicode_minus"] = False
NAVY, YEL, GRAY, ORG = "#1E3A8A", "#F5B800", "#6B7280", "#C2410C"


# ---------- 그림 1: 세 화면 합성 — /demo 동기화 캡처(같은 공연·같은 시점: 2025-07-11, 종료 +15분)
def fig1():
    im = Image.open(SHOT / "demo_capture.png").convert("RGB").crop((110, 80, 1330, 1630))
    im.save(OUT / "fig1.png", optimize=True)


def box(ax, x, y, w, h, text, fc="#EEF2FF", ec=NAVY, fs=10, bold=False):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.02,rounding_size=0.04", fc=fc, ec=ec, lw=1.8))
    ax.text(x + w / 2, y + h / 2, text, ha="center", va="center", fontsize=fs, weight="bold" if bold else "normal", wrap=True)


def arrow(ax, x1, y1, x2, y2, color=NAVY):
    ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle="-|>", mutation_scale=18, color=color, lw=2.0))


# ---------- 그림 2: 데이터 처리 흐름과 당일 운영 흐름
def fig2():
    fig, ax = plt.subplots(figsize=(10, 6.0))
    ax.set_xlim(0, 10); ax.set_ylim(0, 6.0); ax.axis("off")
    ax.text(0.1, 5.75, "① 데이터 처리(사전 계산)", fontsize=17, weight="bold", color=NAVY)
    src = ["입출차 2025\n(94.9만 건)", "연계 데이터\n(관객·기상)", "KOPIS·공연정보\n(회차·러닝타임)", "영문 공연정보·FAQ\n잔디·장미정보"]
    for i, t in enumerate(src):
        box(ax, 0.1, 4.95 - i * 0.62, 2.1, 0.5, t, fs=14)
        arrow(ax, 2.25, 5.2 - i * 0.62, 2.75, 4.3)
    box(ax, 2.8, 3.85, 1.9, 0.9, "정제·표본 보정\n(ID 블록 가중치)\n공연 묶음 구성", fs=14.5)
    arrow(ax, 4.75, 4.3, 5.15, 4.3)
    box(ax, 5.2, 3.85, 1.9, 0.9, "출차 곡선 학습\n(2025. 3.~6.)\n7월 표본 외 검증", fs=14.5)
    arrow(ax, 7.15, 4.3, 7.55, 4.3)
    box(ax, 7.6, 3.85, 2.2, 0.9, "공연별 예보 파일\n(15분 단위 출차량·\n출구별 최대 대기)", fc="#FFF7D6", ec=YEL, fs=14.5, bold=True)
    ax.text(0.1, 2.0, "② 공연 당일 운영", fontsize=17, weight="bold", color=NAVY)
    steps = ["예보 확인\n(운영 화면)", "화면별 안내 출구\n확인·표출 승인", "현장 안내 화면\n(출구·흐름·대기)", "모바일 화면\n(길찾기·대기 장소)"]
    for i, t in enumerate(steps):
        box(ax, 0.1 + i * 2.45, 0.6, 2.1, 0.95, t, fs=14.5)
        if i < 3:
            arrow(ax, 2.25 + i * 2.45, 1.07, 2.5 + i * 2.45, 1.07)
    ax.text(0.1, 0.2, "실시간 보조: 주차 합계(기관)·공원 인구(서울시)·날씨(기상청) / 비상 모드: 모든 화면 '안내 요원의 지시에 따라 주세요'",
            fontsize=12.5, color=GRAY)
    arrow(ax, 8.7, 3.8, 1.2, 1.6, color=YEL)
    fig.tight_layout(); fig.savefig(OUT / "fig2.png", dpi=200); plt.close(fig)


# ---------- 그림 3: 검증 구간 공연의 예측·실측 출차 곡선 (7월 표본 외)
def fig3():
    idx = json.load(open(ROOT / "web/public/data/events_index.json", encoding="utf-8"))
    test = [e for e in idx if e["split"] == "test"]
    seen, picks = set(), []
    for e in test:
        d = json.load(open(ROOT / f"web/public/data/forecast/{e['event_id']}.json", encoding="utf-8"))
        key = d["sched_end_ts"]
        if key in seen or not any("actual" in b for b in d["bins"]):
            continue
        seen.add(key); picks.append(d)
    picks = sorted(picks, key=lambda d: -d["audience_used"])[:4]
    m = json.load(open(ROOT / "analysis/out/metrics.json", encoding="utf-8"))
    fig, axs = plt.subplots(2, 2, figsize=(10, 5.6), sharex=True)
    for ax, d in zip(axs.flat, picks):
        t = [b["t_min"] for b in d["bins"]]
        ax.fill_between(t, [b["lo"] for b in d["bins"]], [b["hi"] for b in d["bins"]], color=NAVY, alpha=0.12, label="예측 범위(10~90%)")
        ax.plot(t, [b["pred"] for b in d["bins"]], color=NAVY, lw=2, label="예측")
        ax.plot(t, [b.get("actual") for b in d["bins"]], color=ORG, lw=1.6, marker="o", ms=3, label="실측")
        ax.axvline(0, color=GRAY, ls="--", lw=1)
        title = d["title"] if len(d["title"]) <= 26 else d["title"][:25] + "…"
        y, mo, dd = d['sched_end_ts'][:10].split("-"); ax.set_title(f"{int(y)}. {int(mo)}. {int(dd)}. · {title}", fontsize=12)
        ax.grid(alpha=0.25); ax.set_ylim(bottom=0); ax.tick_params(labelsize=11)
    for ax in axs[1]:
        ax.set_xlabel("예정 종료 기준 경과 시간(분)", fontsize=12)
    for ax in axs[:, 0]:
        ax.set_ylabel("15분당 출차 대수(대)", fontsize=12)
    axs[0, 0].legend(fontsize=10.5, loc="upper right")
    o = m["out_of_sample"]["base3"]
    fig.suptitle(f"2025년 7월 표본 외 검증 — 기준선 ③: 최대 출차량 오차 {o['peak_mape']}% · 출차 완료 시각 오차 {o['clear_err_min']}분(12개 묶음)", fontsize=13)
    fig.tight_layout(); fig.savefig(OUT / "fig3.png", dpi=200); plt.close(fig)


# ---------- 그림 4: 시스템 구성도
def fig4():
    fig, ax = plt.subplots(figsize=(10, 4.6))
    ax.set_xlim(0, 10); ax.set_ylim(0, 4.6); ax.axis("off")
    box(ax, 0.1, 2.9, 2.3, 1.3, "분석 파이프라인(Python)\n수집·정제·학습·검증\n→ 정적 예보 파일", fs=12.5)
    arrow(ax, 2.45, 3.55, 3.15, 3.55)
    box(ax, 3.2, 2.6, 3.4, 1.9, "웹 앱(Next.js)\n· 정적 예보 파일(JSON)\n· 소형 서버 함수: 실시간 값 중계,\n  화면 상태 공유, AI 안내(선택)", fc="#FFF7D6", ec=YEL, fs=14, bold=True)
    ext = ["기관 실시간 주차 API", "서울 실시간 도시데이터", "기상청 초단기실황"]
    for i, t in enumerate(ext):
        box(ax, 7.4, 3.75 - i * 0.6, 2.4, 0.45, t, fs=13.5)
        arrow(ax, 7.35, 3.97 - i * 0.6, 6.65, 3.55)
    box(ax, 7.4, 1.95, 2.4, 0.45, "상태 저장 서비스(선택)", fs=13.5)
    arrow(ax, 7.35, 2.17, 6.65, 2.9)
    outs = [("현장 안내 화면\n(기존 디스플레이 브라우저)", 0.1), ("운영 화면(OLFLOW Ops)\n(운영자 PC)", 3.4), ("모바일 화면\n(관객 휴대전화)", 6.7)]
    for t, x in outs:
        box(ax, x, 0.25, 3.0, 0.9, t, fs=14)
    arrow(ax, 4.2, 2.55, 1.6, 1.2); arrow(ax, 4.9, 2.55, 4.9, 1.2); arrow(ax, 5.6, 2.55, 8.2, 1.2)
    ax.text(0.1, 2.35, "개인정보 미수집 · 인증키는 서버에만 보관", fontsize=13, color=GRAY)
    fig.tight_layout(); fig.savefig(OUT / "fig4.png", dpi=200); plt.close(fig)


fig1(); fig2(); fig3(); fig4()
print("ok", sorted(p.name for p in OUT.glob("*.png")))
