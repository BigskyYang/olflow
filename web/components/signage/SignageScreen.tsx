"use client";

import QRCode from "qrcode";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ParkSketch, sketchGates, sketchLandmarks, sketchStations } from "../ParkSketch";
import { StatusMark } from "../StatusDot";
import { walkMinutes } from "@/lib/geo";
import {
  arrowFor,
  candidateGates,
  currentOffset,
  decide,
  defaultScenes,
  flowSeries,
  gateName,
  GATE_ORDER,
  inShowWindow,
  isMock,
  OPS_CONFIG,
  optionAt,
  pickEvent,
  recommendedDeparture,
  screenById,
  SCREENS,
  STATUS_COLOR,
  STATUS_WORD,
  statusOf,
  type CandidateGate,
  type Decision,
} from "@/lib/olflow";
import { siteOrigin, siteShort } from "@/lib/site";
import { availableSpots } from "@/lib/spots";
import type { Arrow, EventIndexItem, Forecast, GateId, ParkSpot, RecommendChoice, SceneId, ScreenDef, Status } from "@/lib/types";
import { useFeed, useNow } from "@/lib/useFeed";
import { opsLinkFailed, sendHeartbeat, useOpsState } from "@/lib/useOpsState";
import { useAt, virtualNow } from "@/lib/virtualTime";

// Departure-board signage. One message
// per scene, Korean loop then English loop, plus a fixed "conclusion" strip on every
// scene so a 3-second glance always gets the answer.
const C = { bg: "#0F1B2D", line: "#2A3A52", hi: "#FFD400", sub: "#AEBBCD", danger: "#D70015", white: "#FFFFFF" };
type Orient = "landscape" | "portrait";
type Lang = "ko" | "en";
const SIZE: Record<Orient, { w: number; h: number }> = { landscape: { w: 1920, h: 1080 }, portrait: { w: 1080, h: 1920 } };
const HEAD_H = 140;
const STRIP_H = 120;
const FOOT_H = 64;

const TXT = {
  ko: {
    title: "차량으로 오신 분 · 출차 안내",
    ends: (hm: string) => `종료 ${hm}`,
    endsPlanned: (hm: string) => `종료 ${hm} 예정 · 종료 직후 예상`,
    maxAbout: "최대 약",
    min: (n: number) => `${n}분`,
    best: "추천",
    nearby: "이 근처 출구",
    carExit: "차량 출구",
    leaveLater: "30분 뒤 출발을 권해요",
    similar: "어느 차량 출구나 비슷해요",
    busy: "지금은 차량 출구가 붐벼요",
    clear: "지금 출발해도 원활해요",
    flowLater: "늦게 나갈수록 덜 붐벼요",
    flowSoon: (hm: string) => `곧 가장 붐벼요 · ${hm} 이후 출발 권장`,
    now: "지금",
    leaveAt: (hm: string) => `${hm}부터 더 여유`,
    stripWait: "출차 대기 최대 약",
    stripBest: "추천 출구",
    waitTitle: "기다리는 동안",
    walk: (n: number) => `도보 약 ${n}분`,
    qr: "휴대폰으로 보기",
    lang: "한국어",
    sample: "샘플 데이터",
    src: "출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr) · 한국체육산업개발(주) · © OpenStreetMap 기여자(ODbL)",
    follow: "현장 안내를 따라 주세요",
    idle: "오늘은 출차 안내 시간이 아니에요",
    next: (d: string) => `다음 공연 ${d}`,
  },
  en: {
    title: "Car exit guide for drivers",
    ends: (hm: string) => `Ends ${hm}`,
    endsPlanned: (hm: string) => `Ends ${hm} (planned) · forecast for right after`,
    maxAbout: "up to about",
    min: (n: number) => `${n} min`,
    best: "Best",
    nearby: "Nearby exit",
    carExit: "Car exit",
    leaveLater: "Leave 30 min later",
    similar: "All car exits are similar",
    busy: "Car exits are busy now",
    clear: "Leaving now is fine",
    flowLater: "Leaving later means less waiting",
    flowSoon: (hm: string) => `Peak coming · leave after ${hm}`,
    now: "Now",
    leaveAt: (hm: string) => `Easier from ${hm}`,
    stripWait: "exit wait up to about",
    stripBest: "Best exit",
    waitTitle: "While you wait",
    walk: (n: number) => `~${n} min walk`,
    qr: "Open on your phone",
    lang: "English",
    sample: "Sample data",
    src: "Source: KOPIS (www.kopis.or.kr) · KSPO & CO · © OpenStreetMap contributors (ODbL)",
    follow: "Please follow on-site guidance",
    idle: "No exit guidance today",
    next: (d: string) => `Next show ${d}`,
  },
} as const;

const hm = (d: Date | string) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false }).format(typeof d === "string" ? new Date(d) : d);

function useStageScale(w: number, h: number) {
  const [s, setS] = useState(1);
  useEffect(() => {
    const fit = () => setS(Math.min(window.innerWidth / w, window.innerHeight / h));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [w, h]);
  return s;
}

function Stage({ orient, bg, children }: { orient: Orient; bg: string; children: React.ReactNode }) {
  const { w, h } = SIZE[orient];
  const s = useStageScale(w, h);
  return (
    <div className="on-dark fixed inset-0 overflow-hidden" style={{ background: bg }}>
      <div className="absolute left-1/2 top-1/2 flex flex-col overflow-hidden text-white" style={{ width: w, height: h, background: bg, transform: `translate(-50%, -50%) scale(${s})`, transformOrigin: "center" }}>
        {children}
      </div>
    </div>
  );
}

function ArrowIcon({ dir, size }: { dir: Exclude<Arrow, "none">; size: number }) {
  const rot = dir === "left" ? -90 : dir === "right" ? 90 : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={dir} style={{ transform: `rotate(${rot}deg)` }}>
      <path d="M50 6 L92 52 H64 V94 H36 V52 H8 Z" fill="currentColor" />
    </svg>
  );
}
export function CarIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size * 0.72} viewBox="0 0 100 72" role="img" aria-label="car">
      <path
        d="M14 34 L24 12 Q27 6 34 6 H66 Q73 6 76 12 L86 34 Q96 36 96 46 V60 Q96 64 92 64 H86 A10 10 0 0 1 66 64 H34 A10 10 0 0 1 14 64 H8 Q4 64 4 60 V46 Q4 36 14 34 Z M26 32 H74 L67 15 Q66 13 63 13 H37 Q34 13 33 15 Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <circle cx={24} cy={62} r={8} fill="currentColor" />
      <circle cx={76} cy={62} r={8} fill="currentColor" />
    </svg>
  );
}
function WarningIcon() {
  return (
    <svg width={260} height={230} viewBox="0 0 120 106" aria-hidden>
      <path d="M60 4 L116 102 H4 Z" fill="none" stroke="#FFFFFF" strokeWidth={8} strokeLinejoin="round" />
      <rect x={55} y={36} width={10} height={36} rx={3} fill="#FFFFFF" />
      <circle cx={60} cy={86} r={6} fill="#FFFFFF" />
    </svg>
  );
}

function Header({ lang, now, sub }: { lang: Lang; now: Date | null; sub?: string }) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-8 px-[72px]" style={{ height: HEAD_H, borderBottom: `2px solid ${C.line}` }}>
      <div className="flex min-w-0 items-center gap-6">
        <CarIcon size={80} />
        <div className="min-w-0">
          <h1 className="truncate font-bold leading-tight" style={{ fontSize: 56 }}>
            {TXT[lang].title}
          </h1>
          {sub && (
            <p className="mt-1 truncate" style={{ fontSize: 28, color: C.sub }}>
              {sub}
            </p>
          )}
        </div>
      </div>
      <div className="tnum shrink-0 whitespace-nowrap font-bold leading-none" style={{ fontSize: 64 }}>
        {now ? hm(now) : "--:--"}
      </div>
    </div>
  );
}

function FullMessage({ orient, ko, en, bg = C.bg, icon, sub }: { orient: Orient; ko: string; en: string; bg?: string; icon?: React.ReactNode; sub?: string }) {
  return (
    <Stage orient={orient} bg={bg}>
      <div className="flex flex-1 flex-col items-center justify-center gap-10 px-16 text-center" role="status">
        {icon}
        <p className="font-bold leading-tight" style={{ fontSize: orient === "landscape" ? 110 : 96 }}>
          {ko}
        </p>
        <p className="font-semibold leading-tight" style={{ fontSize: 66, color: bg === C.bg ? C.sub : C.white }}>
          {en}
        </p>
        {sub && (
          <p className="mt-6 font-semibold" style={{ fontSize: 44, color: C.sub }}>
            {sub}
          </p>
        )}
      </div>
    </Stage>
  );
}

/** What the screen concludes right now (used by the fixed strip and the gates scene). */
function conclusion(d: Decision, gates: CandidateGate[], offset: number) {
  if (d.kind === "gate") {
    const g = gates.find((x) => x.id === d.gate);
    const o = g ? optionAt(g.gate, offset) : null;
    return { type: "gate" as const, gate: d.gate, best: d.isMin, wait: o?.max_wait_min ?? null, status: o ? statusOf(o.max_wait_min) : null };
  }
  if (d.why === "clear") return { type: "clear" as const };
  return { type: "later" as const, why: d.why };
}

function Strip({ lang, c, screen }: { lang: Lang; c: ReturnType<typeof conclusion>; screen: ScreenDef | null }) {
  const t = TXT[lang];
  const vehicle = screen?.space === "vehicle";
  const arrow = c.type === "gate" && vehicle ? arrowFor(screen, c.gate) : "none";
  const base = "flex shrink-0 items-center gap-6 px-[72px] font-bold";
  if (c.type === "gate")
    return (
      <div className={base} style={{ height: STRIP_H, background: c.best ? C.hi : C.bg, color: c.best ? C.bg : C.white, borderBottom: c.best ? "none" : `4px solid ${C.hi}` }}>
        {arrow !== "none" ? <ArrowIcon dir={arrow} size={72} /> : <CarIcon size={72} />}
        <span style={{ fontSize: 64 }}>{gateName(c.gate, lang)}</span>
        {c.wait !== null && (
          <span className="tnum" style={{ fontSize: 64 }}>
            · <span style={{ fontSize: 38 }}>{t.stripWait}</span> {t.min(c.wait)}
          </span>
        )}
        <span className="ml-auto rounded-md px-4 py-1" style={{ fontSize: 34, background: c.best ? C.bg : "transparent", color: c.best ? C.hi : C.sub, border: c.best ? "none" : `2px solid ${C.sub}` }}>
          {c.best ? t.stripBest : t.nearby}
        </span>
      </div>
    );
  return (
    <div className={base} style={{ height: STRIP_H, background: c.type === "clear" ? "#14532D" : C.hi, color: c.type === "clear" ? C.white : C.bg }}>
      <span style={{ fontSize: 64 }}>{c.type === "clear" ? t.clear : t.leaveLater}</span>
    </div>
  );
}

// ---- scene: gates ----
function GatesScene({ lang, orient, gates, offset, decision, screen, venue, h }: { lang: Lang; orient: Orient; gates: CandidateGate[]; offset: number; decision: Decision; screen: ScreenDef | null; venue: string; h: number }) {
  const t = TXT[lang];
  const land = orient === "landscape";
  const recId: GateId | null = decision.kind === "gate" ? decision.gate : null;
  const best = decision.kind === "gate" && decision.isMin;
  const vehicle = screen?.space === "vehicle";
  const status: Partial<Record<GateId, Status>> = {};
  for (const g of gates) {
    const o = optionAt(g.gate, offset);
    if (o) status[g.id] = statusOf(o.max_wait_min);
  }
  const hero =
    decision.kind === "none" && decision.why !== "off" && decision.why !== "clear"
      ? { reason: decision.why === "busy" ? t.busy : t.similar, main: t.leaveLater }
      : decision.kind === "none" && decision.why === "clear"
        ? { reason: "", main: t.clear }
        : decision.kind === "none"
          ? { reason: "", main: t.leaveLater }
          : null;
  const sketch = (
    <ParkSketch
      theme="dark"
      title={lang === "ko" ? "출구 위치" : "Exit locations"}
      origin={screen ? { id: "here", label: "", lat: screen.lat, lng: screen.lng, approx: screen.approx } : null}
      hereLabel={lang === "ko" ? "여기" : "You"}
      gates={sketchGates(lang, status, recId)}
      landmarks={sketchLandmarks(lang, [venue])}
      stations={sketchStations(lang)}
      route={vehicle}
      recCar={!vehicle}
      scale={1.4}
      minLabel={40}
      className="h-full w-full"
    />
  );
  const heroH = hero ? 230 : 0;
  const rowsH = (land ? h - 40 : h - 640) - heroH;
  const rowH = Math.floor(rowsH / Math.max(1, gates.length));
  const nameSize = lang === "ko" ? 96 : 60;
  const minSize = lang === "ko" ? 96 : 76;
  const rows = (
    <div className="flex min-w-0 flex-1 flex-col">
      {hero && (
        <div className="flex flex-col justify-center" style={{ height: heroH }}>
          {hero.reason && (
            <p className="font-semibold leading-tight" style={{ fontSize: 44, color: C.sub }}>
              {hero.reason}
            </p>
          )}
          <p className="font-bold leading-tight" style={{ fontSize: lang === "ko" ? 104 : 84, color: C.hi }}>
            {hero.main}
          </p>
        </div>
      )}
      <ul className="flex flex-col gap-3">
        {gates.map((g) => {
          const o = optionAt(g.gate, offset);
          const st = o ? statusOf(o.max_wait_min) : null;
          const rec = g.id === recId;
          const fill = rec && best;
          const arrow = rec && vehicle ? arrowFor(screen, g.id) : "none";
          return (
            <li
              key={g.id}
              className="grid items-center gap-6 px-8"
              style={{
                height: rowH - 12,
                gridTemplateColumns: "auto minmax(0,1fr) auto auto",
                background: fill ? C.hi : "transparent",
                color: fill ? C.bg : C.white,
                borderRadius: 8,
                border: fill ? "none" : rec ? `5px solid ${C.hi}` : `2px solid ${C.line}`,
              }}
            >
              <span className="flex w-[100px] justify-center">{rec ? arrow !== "none" ? <ArrowIcon dir={arrow} size={90} /> : <CarIcon size={90} /> : null}</span>
              <span className="min-w-0">
                <span className="block truncate font-bold leading-none" style={{ fontSize: nameSize }}>
                  {gateName(g.id, lang)}
                </span>
                {rec && (
                  <span className="mt-2 inline-block font-bold" style={{ fontSize: 30, background: fill ? C.bg : "transparent", color: C.hi, padding: "2px 12px", borderRadius: 6, border: fill ? "none" : `2px solid ${C.hi}` }}>
                    {best ? `${t.best} · ${t.carExit}` : t.nearby}
                  </span>
                )}
                {lang === "en" && st && (
                  <span className="mt-3 flex items-center gap-3 whitespace-nowrap">
                    <StatusMark status={st} size={30} surface="dark" ring={fill ? C.bg : undefined} />
                    <span className="font-bold" style={{ fontSize: 44 }}>
                      {STATUS_WORD[st].en}
                    </span>
                  </span>
                )}
              </span>
              {lang === "ko" && st ? (
                <span className="flex items-center gap-4 whitespace-nowrap">
                  <StatusMark status={st} size={40} surface="dark" ring={fill ? C.bg : undefined} />
                  <span className="font-bold" style={{ fontSize: 58 }}>
                    {STATUS_WORD[st].ko}
                  </span>
                </span>
              ) : (
                <span />
              )}
              <span className="tnum whitespace-nowrap text-right leading-none">
                {o && (
                  <>
                    <span className="font-semibold" style={{ fontSize: 34 }}>
                      {t.maxAbout}{" "}
                    </span>
                    <span className="font-bold" style={{ fontSize: minSize }}>
                      {t.min(o.max_wait_min)}
                    </span>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
  return land ? (
    <div className="flex gap-10 px-[56px] py-5" style={{ height: h }}>
      <div className="w-[680px] shrink-0">{sketch}</div>
      {rows}
    </div>
  ) : (
    <div className="flex flex-col gap-6 px-[48px] py-5" style={{ height: h }}>
      <div className="h-[600px] shrink-0">{sketch}</div>
      {rows}
    </div>
  );
}

// ---- scene: flow ----
function FlowScene({ lang, orient, fc, nowT, h }: { lang: Lang; orient: Orient; fc: Forecast; nowT: number; h: number }) {
  const t = TXT[lang];
  const land = orient === "landscape";
  const series = flowSeries(fc);
  if (series.length < 2) return null;
  const recT = recommendedDeparture(series, nowT);
  const W = land ? 1776 : 984;
  const CH = land ? h - 150 : 900;
  const t0 = series[0].t;
  const t1 = series[series.length - 1].t + 15;
  const max = Math.max(...series.map((p) => p.pred), 1);
  const X = (tm: number) => ((tm - t0) / (t1 - t0)) * W;
  const top = 130;
  const base = CH - 60;
  const Y = (v: number) => base - (v / max) * (base - top);
  const pts = series.map((p) => ({ x: X(p.t + 7.5), y: Y(p.pred), status: p.status, t: p.t }));
  const runs: { status: Status; x0: number; x1: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i].status;
    const last = runs[runs.length - 1];
    if (last && last.status === s) last.x1 = pts[i + 1].x;
    else runs.push({ status: s, x0: pts[i].x, x1: pts[i + 1].x });
  }
  const peakT = series.reduce((a, b) => (b.pred > a.pred ? b : a)).t;
  const nowStatus = series.filter((p) => p.t <= nowT).pop()?.status ?? series[0].status;
  const recHm = recT !== null ? hm(new Date(new Date(fc.sched_end_ts).getTime() + recT * 60_000)) : null;
  const title = nowT >= 0 && nowStatus === "light" ? t.clear : nowT < peakT && recHm ? t.flowSoon(recHm) : t.flowLater;
  const nowX = Math.min(W - 10, Math.max(10, X(nowT)));
  const nowTextX = Math.min(W - 90, Math.max(90, nowX));
  const recX = recT !== null ? X(recT + 7.5) : null;
  const chipX = recX !== null ? Math.min(W - 400, Math.max(10, recX - 195)) : 0;
  const near = recX !== null && Math.abs(recX - nowX) < 300;
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
  return (
    <div className="flex flex-col px-[72px] pt-6" style={{ height: h }}>
      <p className="font-bold leading-tight" style={{ fontSize: land ? 68 : 60 }}>
        {title}
      </p>
      <svg viewBox={`0 0 ${W} ${CH}`} className="mt-4 w-full flex-1" role="img" aria-label={title} preserveAspectRatio="xMidYMid meet">
        {pts.slice(0, -1).map((p, i) => {
          const q = pts[i + 1];
          return <path key={i} d={`M${p.x},${base} L${p.x},${p.y} L${q.x},${q.y} L${q.x},${base} Z`} fill={STATUS_COLOR[p.status]} opacity={0.9} />;
        })}
        <path d={line} fill="none" stroke={C.white} strokeWidth={10} strokeLinejoin="round" strokeLinecap="round" className="draw-in" pathLength={1} />
        <line x1={0} x2={W} y1={base} y2={base} stroke={C.line} strokeWidth={4} />
        {runs
          .filter((r) => r.x1 - r.x0 > 160)
          .map((r, i) => (
            <text key={i} x={(r.x0 + r.x1) / 2} y={base - 24} textAnchor="middle" fontSize={40} fontWeight={800} fill={C.bg}>
              {STATUS_WORD[r.status][lang]}
            </text>
          ))}
        <line x1={X(0)} x2={X(0)} y1={base} y2={base + 16} stroke={C.sub} strokeWidth={4} />
        <text x={Math.max(90, X(0))} y={base + 52} textAnchor="middle" fontSize={34} fill={C.sub}>
          {t.ends(hm(fc.sched_end_ts))}
        </text>
        {recX !== null && recHm && (
          <g>
            <line x1={recX} x2={recX} y1={76} y2={base} stroke={C.hi} strokeWidth={6} strokeDasharray="14 10" />
            <rect x={chipX} y={8} width={390} height={64} rx={32} fill={C.hi} />
            <text x={chipX + 195} y={52} textAnchor="middle" fontSize={36} fontWeight={800} fill={C.bg}>
              {t.leaveAt(recHm)}
            </text>
          </g>
        )}
        <text x={nowTextX} y={near ? 118 : 56} textAnchor="middle" fontSize={40} fontWeight={800} fill={C.white}>
          {t.now} ▼
        </text>
        <line x1={nowX} x2={nowX} y1={near ? 128 : 66} y2={base} stroke={C.white} strokeWidth={4} />
      </svg>
    </div>
  );
}

// ---- scene: while you wait ----
function WaitScene({ lang, orient, screen, list, loop, qr, h }: { lang: Lang; orient: Orient; screen: ScreenDef | null; list: ParkSpot[]; loop: number; qr: { svg: string; short: string | null } | null; h: number }) {
  const t = TXT[lang];
  const land = orient === "landscape";
  const spot = list.length ? list[loop % list.length] : null;
  return (
    <div className={`flex ${land ? "flex-row items-center" : "flex-col"} gap-12 px-[72px] py-6`} style={{ height: h }}>
      <div className="flex min-w-0 flex-1 flex-col justify-center">
        <p className="font-semibold" style={{ fontSize: 44, color: C.sub }}>
          {t.waitTitle}
        </p>
        {spot && (
          <>
            <p className="mt-3 font-bold leading-tight" style={{ fontSize: 104 }}>
              {lang === "ko" ? spot.name : spot.name_en}
            </p>
            {screen && (
              <p className="tnum mt-4 inline-flex w-fit items-center gap-3 font-bold" style={{ fontSize: 52, background: C.line, padding: "8px 28px", borderRadius: 999 }}>
                {t.walk(walkMinutes(screen, spot))}
              </p>
            )}
          </>
        )}
      </div>
      {spot && screen && (
        <div className={`${land ? "h-[520px] w-[560px]" : "h-[480px] w-full"} shrink-0`}>
          <ParkSketch
            theme="dark"
            focus
            title={lang === "ko" ? spot.name : spot.name_en}
            origin={{ id: "here", label: "", lat: screen.lat, lng: screen.lng, approx: screen.approx }}
            hereLabel={lang === "ko" ? "여기" : "You"}
            gates={[]}
            spots={[{ id: spot.id, label: lang === "ko" ? spot.name : spot.name_en, lat: spot.lat, lng: spot.lng, approx: spot.approx }]}
            routeTo={spot}
            scale={2.6}
            minLabel={40}
            className="h-full w-full"
          />
        </div>
      )}
      {qr && (
        <div className="flex shrink-0 flex-col items-center gap-4">
          <div
            className="bg-white p-4"
            style={{ width: 320, height: 320, borderRadius: 16 }}
            role="img"
            aria-label="QR"
            // QR SVG markup is generated locally by the qrcode library from our own URL.
            dangerouslySetInnerHTML={{ __html: qr.svg }}
          />
          <p className="font-semibold" style={{ fontSize: 34, color: C.sub }}>
            {t.qr}
          </p>
          {qr.short && (
            <p className="tnum font-bold" style={{ fontSize: 40 }}>
              {qr.short}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ---- main ----

interface SceneRef {
  id: SceneId;
  lang: Lang;
}

export function SignageScreen() {
  const sp = useSearchParams();
  const screenId = sp.get("screen") ?? SCREENS[0]?.id ?? "A";
  const screen = screenById(screenId);
  const orient: Orient = sp.get("layout") === "portrait" ? "portrait" : "landscape";
  const isPreview = sp.get("preview") === "1";
  const isThumb = isPreview || sp.get("thumb") === "1";
  const fixedScene = sp.get("scene");
  const realNow = useNow(5_000);
  const at = useAt();
  const [fast, setFast] = useState(true);
  const ops = useOpsState(fast);
  const [qr, setQr] = useState<{ svg: string; short: string | null } | null>(null);
  const [tick, setTick] = useState(0);
  const [nextShow, setNextShow] = useState<EventIndexItem | null>(null);

  const published = ops.state.screens[screenId] ?? { recommend: "auto" as RecommendChoice, event_id: null, approved_at: null, scenes: defaultScenes() };
  const choice: RecommendChoice = useMemo(() => {
    const rec = sp.get("recommend");
    if (isPreview && (rec === "auto" || rec === "off" || GATE_ORDER.includes(rec as GateId))) return rec as RecommendChoice;
    return published.recommend;
  }, [isPreview, sp, published.recommend]);
  const sceneCfg = published.scenes ?? defaultScenes();
  const feed = useFeed(sp.has("event") ? sp.get("event") : published.event_id);
  const fc = feed.fc;
  const now = virtualNow(realNow, fc?.sched_end_ts, at);
  const inWindow = !!(fc && now && inShowWindow(fc.event_id, fc.sched_end_ts, now));

  // fast polling only inside the show window
  useEffect(() => {
    const id = window.setTimeout(() => setFast(inWindow), 0);
    return () => window.clearTimeout(id);
  }, [inWindow]);

  // next show date for the idle screen
  useEffect(() => {
    if (inWindow) return;
    fetch("/data/events_index.json", { cache: "no-store" })
      .then((r) => r.json() as Promise<EventIndexItem[]>)
      .then((list) => setNextShow(pickEvent(list, new Date())))
      .catch(() => setNextShow(null));
  }, [inWindow]);

  const date = fc ? fc.sched_end_ts.slice(0, 10) : "";
  const spots = useMemo(() => (now && date ? availableSpots(now, date, screen) : []), [now, date, screen]);
  const scenes: SceneRef[] = useMemo(() => {
    const langs: Lang[] = sceneCfg.english ? ["ko", "en"] : ["ko"];
    const order = sceneCfg.order.filter((id) => id !== "wait" || spots.length > 0);
    return langs.flatMap((lang) => order.map((id) => ({ id, lang })));
  }, [sceneCfg, spots.length]);

  const fixedIdx = fixedScene ? scenes.findIndex((s) => `${s.id}-${s.lang}` === fixedScene) : -1;
  const idx = fixedScene ? Math.max(0, fixedIdx) : tick % Math.max(1, scenes.length);
  const cur = scenes[idx] ?? { id: "gates" as SceneId, lang: "ko" as Lang };
  useEffect(() => {
    if (fixedScene) return;
    const tmo = window.setTimeout(() => setTick((x) => x + 1), (sceneCfg.durations[cur.id] ?? 8) * 1000);
    return () => window.clearTimeout(tmo);
  }, [fixedScene, tick, cur.id, sceneCfg]);

  const stateStamp = ops.state.updated_at;
  const emergency = ops.state.emergency;
  useEffect(() => {
    if (isThumb || ops.mode === "loading" || !screen) return;
    const beat = () => sendHeartbeat(ops.mode, screen.id, stateStamp, emergency);
    const first = window.setTimeout(beat, 0);
    const tm = window.setInterval(beat, (fast ? OPS_CONFIG.heartbeat_sec : OPS_CONFIG.ops_poll_slow_sec) * 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(tm);
    };
  }, [isThumb, ops.mode, screen, stateStamp, emergency, fast]);

  const vehicle = screen?.space === "vehicle";
  const eventId = feed.event?.event_id ?? fc?.event_id ?? null;
  useEffect(() => {
    if (!eventId || vehicle) return; // no QR on vehicle-lane screens (never invite scanning while driving)
    const q = new URLSearchParams({ event: eventId, screen: screenId });
    const url = `${siteOrigin()}/m?${q.toString()}`;
    QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0F1B2D", light: "#FFFFFF" } })
      .then((svg) => setQr({ svg, short: siteShort("/m") }))
      .catch(() => setQr(null));
  }, [eventId, screenId, vehicle]);

  const nowMs = realNow?.getTime() ?? 0;
  if (realNow && opsLinkFailed(ops.mode, ops.lastOkAt, nowMs, fast)) return <FullMessage orient={orient} ko={TXT.ko.follow} en={TXT.en.follow} />;
  if (emergency) return <FullMessage orient={orient} bg={C.danger} icon={<WarningIcon />} ko="안내 요원의 지시에 따라 주세요" en="Follow staff instructions" />;
  if (feed.status === "loading" || ops.mode === "loading" || !realNow) return <Stage orient={orient} bg={C.bg}>{null}</Stage>;
  const idleSub = nextShow ? `${TXT.ko.next(fmtDay(nextShow.date))} · ${TXT.en.next(fmtDay(nextShow.date))}` : undefined;
  if (feed.status === "no_event" || (fc && now && !inWindow)) return <FullMessage orient={orient} ko={TXT.ko.idle} en={TXT.en.idle} sub={idleSub} icon={<span className="font-bold" style={{ fontSize: 56, color: C.sub }}>OLFLOW</span>} />;
  const gates = fc ? candidateGates(fc) : [];
  const offset = fc && now ? currentOffset(fc, now) : null;
  if (feed.status !== "ok" || !fc || !gates.length || offset === null || !now) return <FullMessage orient={orient} ko={TXT.ko.follow} en={TXT.en.follow} />;

  const decision = decide(fc, offset, choice, screen?.gate_priority ?? null);
  const concl = conclusion(decision, gates, offset);
  const nowT = (now.getTime() - new Date(fc.sched_end_ts).getTime()) / 60_000;
  const lang = cur.lang;
  const t = TXT[lang];
  const title = lang === "en" && fc.title_en ? fc.title_en : fc.title;
  const sub = `${title} · ${nowT < 0 ? t.endsPlanned(hm(fc.sched_end_ts)) : t.ends(hm(fc.sched_end_ts))}`;
  // In the gates scene a time-shift conclusion is already the hero line, so the strip is skipped there.
  const showStrip = !(cur.id === "gates" && concl.type !== "gate");
  const bodyH = SIZE[orient].h - HEAD_H - (showStrip ? STRIP_H : 0) - FOOT_H;
  const loop = Math.floor(tick / Math.max(1, scenes.length));
  const mock = isMock(fc);

  return (
    <Stage orient={orient} bg={C.bg}>
      <Header lang={lang} now={now} sub={sub} />
      {showStrip && <Strip lang={lang} c={concl} screen={screen} />}
      <div key={`${cur.id}-${lang}`} className="fade-in" style={{ height: bodyH }}>
        {cur.id === "gates" && <GatesScene lang={lang} orient={orient} gates={gates} offset={offset} decision={decision} screen={screen} venue={fc.venue_code} h={bodyH} />}
        {cur.id === "flow" && <FlowScene lang={lang} orient={orient} fc={fc} nowT={nowT} h={bodyH} />}
        {cur.id === "wait" && <WaitScene lang={lang} orient={orient} screen={screen} list={spots} loop={loop} qr={vehicle ? null : qr} h={bodyH} />}
      </div>
      <div className="flex shrink-0 items-center gap-4 px-[72px]" style={{ height: FOOT_H }}>
        <span className="flex items-center gap-3" aria-hidden>
          {scenes.map((s, i) => (
            <span key={`${s.id}-${s.lang}`} className="inline-block rounded-full" style={{ width: 14, height: 14, background: i === idx ? C.white : C.line }} />
          ))}
          <span className="ml-2" style={{ fontSize: 22, color: C.sub }}>
            {t.lang}
          </span>
        </span>
        <span className="ml-auto truncate" style={{ fontSize: 18, color: C.sub }}>
          {t.src}
        </span>
      </div>
      {mock && (
        <div className="pointer-events-none absolute bottom-[72px] right-6 rounded px-3 py-1 font-semibold" style={{ fontSize: 22, color: C.sub, border: `1px solid ${C.line}` }}>
          {t.sample}
        </div>
      )}
      {isPreview && (
        <div className="fixed right-0 top-0 z-10 px-3 py-1 text-sm font-bold" style={{ background: C.hi, color: C.bg }}>
          변경안
        </div>
      )}
    </Stage>
  );
}

function fmtDay(iso: string) {
  const d = new Date(`${iso}T12:00:00+09:00`);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
