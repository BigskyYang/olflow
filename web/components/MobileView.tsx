"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LangToggle, useT } from "./LangProvider";
import { ParkSketch, gatePoint, sketchGates, sketchLandmarks, sketchStations } from "./ParkSketch";
import { CrowdLevel, StatusDot, StatusMark } from "./StatusDot";
import { kakaoRouteUrl, walkMinutes } from "@/lib/geo";
import { candidateGates, currentOffset, decide, gateName, inShowWindow, isMock, offsetsOf, optionAt, overallReductionPct, screenById, statusOf, STATUS_COLOR_LIGHT } from "@/lib/olflow";
import { availableSpots, closedSpots } from "@/lib/spots";
import roseNames from "@/data/rose_names.json";
import parkingLots from "@/data/parking_lots.json";

const ROSE_NAMES = roseNames as string[];
type Lot = { id: string; name: string; name_en: string; lat: number; lng: number; approx: boolean; gate_priority: GateId[] };
const LOTS = parkingLots.lots as Lot[];
const LOT_KEY = "olflow.lot";
import type { GateId, LiveCity, Status } from "@/lib/types";
import { useFeed, useNow } from "@/lib/useFeed";
import { useOpsState } from "@/lib/useOpsState";
import { useAt, virtualNow } from "@/lib/virtualTime";

// Map-first mobile view: schematic map as the background,
// a 3-snap bottom sheet on top. Text kept to labels and numbers.

const SNAPS = [0.2, 0.55, 0.9]; // share of viewport height
const SNAP_LABEL = ["접힘", "중간", "펼침"];

function useCity() {
  const [c, setC] = useState<LiveCity | null>(null);
  useEffect(() => {
    fetch("/api/live/citydata", { cache: "no-store" })
      .then((r) => r.json() as Promise<LiveCity>)
      .then(setC)
      .catch(() => setC(null));
  }, []);
  return c;
}

function Sheet({ snap, setSnap, children }: { snap: number; setSnap: (n: number) => void; children: React.ReactNode }) {
  const drag = useRef<{ y0: number; h0: number } | null>(null);
  const [dragH, setDragH] = useState<number | null>(null);
  const vh = () => (typeof window === "undefined" ? 800 : window.innerHeight);
  const onDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { y0: e.clientY, h0: SNAPS[snap] * vh() };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    setDragH(Math.min(vh() * 0.95, Math.max(vh() * 0.12, drag.current.h0 - (e.clientY - drag.current.y0))));
  };
  const onUp = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const moved = Math.abs(e.clientY - drag.current.y0);
    const h = dragH ?? drag.current.h0;
    drag.current = null;
    setDragH(null);
    if (moved < 6) return setSnap((snap + 1) % SNAPS.length); // tap = next snap
    const ratio = h / vh();
    let best = 0;
    SNAPS.forEach((s, i) => Math.abs(s - ratio) < Math.abs(SNAPS[best] - ratio) && (best = i));
    setSnap(best);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setSnap(Math.min(2, snap + 1));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSnap(Math.max(0, snap - 1));
    }
  };
  return (
    <section
      aria-label="안내 시트"
      className="absolute inset-x-0 bottom-0 z-10 flex flex-col rounded-t-[28px] bg-white shadow-[0_-8px_30px_rgba(15,27,45,0.15)] transition-[height] duration-300 ease-out"
      style={{ height: dragH ?? `${SNAPS[snap] * 100}dvh` }}
    >
      <button
        type="button"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onKeyDown={onKey}
        aria-label={`시트 높이: ${SNAP_LABEL[snap]} (위·아래 화살표 또는 눌러서 변경)`}
        aria-expanded={snap > 0}
        className="flex h-8 w-full shrink-0 touch-none items-center justify-center"
      >
        <span aria-hidden className="h-1.5 w-12 rounded-full bg-line" />
      </button>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">{children}</div>
    </section>
  );
}

function MiniCurve({ values, offsets, curOff, status }: { values: number[]; offsets: number[]; curOff: number; status: Status }) {
  const W = 300;
  const H = 90;
  const max = Math.max(...values, 1);
  const X = (i: number) => 16 + (i / Math.max(1, values.length - 1)) * (W - 32);
  const Y = (v: number) => H - 22 - (v / max) * (H - 44);
  const d = values.map((v, i) => `${i ? "L" : "M"}${X(i)},${Y(v)}`).join(" ");
  const ci = Math.max(0, offsets.indexOf(curOff));
  const li = offsets.indexOf(curOff + 30);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[90px] w-full" aria-hidden>
      <path d={`${d} L${X(values.length - 1)},${H - 22} L${X(0)},${H - 22} Z`} fill={STATUS_COLOR_LIGHT[status]} opacity={0.12} />
      <path d={d} fill="none" stroke={STATUS_COLOR_LIGHT[status]} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" className="draw-in" pathLength={1} />
      {values.map((v, i) => (
        <circle key={i} cx={X(i)} cy={Y(v)} r={i === ci ? 7 : 4} fill={i === ci ? "#1E3A8A" : "#fff"} stroke="#1E3A8A" strokeWidth={2} />
      ))}
      <text x={X(ci)} y={12} textAnchor="middle" fontSize={12} fontWeight={700} fill="#1E3A8A">
        ▼
      </text>
      {li >= 0 && (
        <text x={X(li)} y={12} textAnchor="middle" fontSize={12} fontWeight={700} fill="#B45309">
          ▼
        </text>
      )}
      {offsets.map((o, i) => (
        <text key={o} x={X(i)} y={H - 4} textAnchor="middle" fontSize={12} fill="#4B5563">
          {o === 0 ? "0" : `+${o}`}
        </text>
      ))}
    </svg>
  );
}

export function MobileView() {
  const { t, lang } = useT();
  const sp = useSearchParams();
  const screen = screenById(sp.get("screen"));
  const [fast, setFast] = useState(true);
  const ops = useOpsState(fast);
  const published = screen ? ops.state.screens[screen.id] : undefined;
  const feed = useFeed(sp.has("event") ? sp.get("event") : (published?.event_id ?? null));
  const realNow = useNow(15_000);
  const at = useAt();
  const vnow = virtualNow(realNow, feed.fc?.sched_end_ts, at);
  const inWin = !!(feed.fc && vnow && inShowWindow(feed.fc.event_id, feed.fc.sched_end_ts, vnow));
  useEffect(() => {
    const id = window.setTimeout(() => setFast(inWin), 0);
    return () => window.clearTimeout(id);
  }, [inWin]);
  const city = useCity();
  const initialSnap = Math.max(0, Math.min(2, Number(sp.get("sheet") ?? 1) || 0));
  const [snap, setSnap] = useState(initialSnap);
  const [pick, setPick] = useState<GateId | null>(null);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  // Parked lot (optional): its nearest-gate order replaces the sign's when chosen.
  const [lotId, setLotId] = useState<string | null>(() => {
    const q = sp.get("lot");
    if (q) return q;
    try {
      return typeof window === "undefined" ? null : window.localStorage.getItem(LOT_KEY);
    } catch {
      return null;
    }
  });
  const chooseLot = (id: string | null) => {
    setLotId(id);
    try {
      if (id) window.localStorage.setItem(LOT_KEY, id);
      else window.localStorage.removeItem(LOT_KEY);
    } catch {
      /* storage unavailable: keep in memory only */
    }
  };
  const [geoErr, setGeoErr] = useState(false);

  if (ops.state.emergency) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-6 bg-danger px-6 text-center text-white" role="alert">
        <svg width={88} height={78} viewBox="0 0 120 106" aria-hidden>
          <path d="M60 4 L116 102 H4 Z" fill="none" stroke="#FFFFFF" strokeWidth={8} strokeLinejoin="round" />
          <rect x={55} y={36} width={10} height={36} rx={3} fill="#FFFFFF" />
          <circle cx={60} cy={86} r={6} fill="#FFFFFF" />
        </svg>
        <p className="text-3xl font-bold leading-snug">안내 요원의 지시에 따라 주세요</p>
        <p className="text-xl font-semibold">Follow staff instructions</p>
      </div>
    );
  }

  const fc = feed.fc;
  const now = virtualNow(realNow, fc?.sched_end_ts, at);
  const gates = fc ? candidateGates(fc) : [];
  const curOff = fc && now ? currentOffset(fc, now) : null;
  const links = (
    <nav className="mt-4 flex gap-2 text-sm font-semibold">
      {fc && (
        <Link href={`/event/${fc.event_id}`} className="flex min-h-11 items-center rounded-full bg-canvas px-4 text-brand">
          {t("m.detail")}
        </Link>
      )}
    </nav>
  );

  if (feed.status === "loading" || !realNow) return <div className="h-[100dvh] animate-pulse bg-[#EEF2F8]" aria-busy="true" />;
  if (feed.status !== "ok" || !fc || !gates.length || curOff === null) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#EEF2F8] px-6 text-center">
        <p className="text-2xl font-bold" role="status">
          {t("m.nodata")}
        </p>
        {links}
      </main>
    );
  }

  const lot = LOTS.find((l) => l.id === lotId) ?? null;
  const d = decide(fc, curOff, published?.recommend ?? "auto", lot?.gate_priority ?? screen?.gate_priority ?? null);
  const recId: GateId | null = d.kind === "gate" ? d.gate : null;
  const status: Partial<Record<GateId, Status>> = {};
  for (const g of gates) {
    const o = optionAt(g.gate, curOff);
    if (o) status[g.id] = statusOf(o.max_wait_min);
  }
  const recOpt = recId ? optionAt(gates.find((g) => g.id === recId)!.gate, curOff) : null;
  const pct = overallReductionPct(gates, curOff);
  const sel = gates.find((g) => g.id === (pick ?? recId ?? gates[0].id)) ?? gates[0];
  const offs = offsetsOf(fc);
  const selNow = optionAt(sel.gate, curOff);
  const selLater = optionAt(sel.gate, curOff + 30);
  const date = fc.sched_end_ts.slice(0, 10);
  const origin = me ?? (screen ? { lat: screen.lat, lng: screen.lng } : null);
  const sorted = availableSpots(now!, date, origin);
  const closed = closedSpots(now!, date);
  const recPt = recId ? gatePoint(recId) : null;
  const mock = isMock(fc);
  const nowT = now ? (now.getTime() - new Date(fc.sched_end_ts).getTime()) / 60_000 : 0;
  const best = d.kind === "gate" && d.isMin;
  const title = lang === "en" && fc.title_en ? fc.title_en : fc.title;

  const locate = () => {
    if (!navigator.geolocation) return setGeoErr(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setMe({ lat: p.coords.latitude, lng: p.coords.longitude });
        setGeoErr(false);
      },
      () => setGeoErr(true),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
    );
  };

  return (
    <div className="relative h-[100dvh] overflow-hidden bg-gradient-to-b from-[#EEF2F8] to-[#E6E9F7]">
      {/* map background */}
      <div className="absolute inset-x-0 top-0 transition-[bottom] duration-300" style={{ bottom: `${SNAPS[Math.min(snap, 1)] * 100}dvh` }}>
        <ParkSketch
          theme="light"
          focus
          title={lang === "ko" ? "출구 위치" : "Exit locations"}
          origin={
            lot
              ? { id: "here", label: "", lat: lot.lat, lng: lot.lng, approx: lot.approx }
              : origin
                ? { id: "here", label: "", lat: origin.lat, lng: origin.lng, approx: me ? false : screen?.approx }
                : null
          }
          hereLabel={lot ? (lang === "ko" ? "내 차" : "Your car") : lang === "ko" ? (me ? "내 위치" : "안내판") : me ? "You" : "Sign"}
          gates={sketchGates(lang, status, recId)}
          landmarks={sketchLandmarks(lang, [fc.venue_code])}
          stations={sketchStations(lang)}
          spots={snap === 2 ? sorted.map((s) => ({ id: s.id, label: lang === "en" ? s.name_en : s.name, lat: s.lat, lng: s.lng, approx: s.approx })) : []}
          scale={1.5}
          className="h-full w-full"
        />
      </div>

      {/* floating chips */}
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 p-3">
        <span className="min-w-0 truncate rounded-full bg-white/95 px-4 py-2.5 text-[13px] font-semibold text-ink shadow-sm">{title}</span>
        <span className="shrink-0 rounded-full bg-white/95 shadow-sm">
          <LangToggle />
        </span>
      </div>

      <Sheet snap={snap} setSnap={setSnap}>
        {/* collapsed: one line + route */}
        <div className="flex items-center justify-between gap-3">
          <h1 className="tnum text-[22px] font-bold leading-snug text-ink">
            {recId && recOpt ? (
              <>
                <span className={`rounded-md px-1.5 ${best ? "bg-sign-hi" : "ring-2 ring-[#E5B800]"}`}>{gateName(recId, lang)}</span>
                {!best && <span className="ml-1 align-middle text-[12px] font-semibold text-ink-2">{lang === "ko" ? "이 근처 출구" : "nearby exit"}</span>}
                <span className="block text-[15px] font-semibold text-ink-2">
                  {lang === "ko" ? `출차 대기 최대 약 ${recOpt.max_wait_min}분` : `Exit wait up to about ${recOpt.max_wait_min} min`}
                </span>
              </>
            ) : d.kind === "none" && d.why === "clear" ? (
              lang === "ko" ? "지금 출발해도 원활해요" : "Leaving now is fine"
            ) : (
              t(d.kind === "none" && d.why === "busy" ? "m.busy" : d.kind === "none" && d.why === "off" ? "m.off" : "m.similar")
            )}
          </h1>
          {recPt && (
            <a
              href={kakaoRouteUrl(`올림픽공원 ${recPt.name}`, recPt.lat, recPt.lng)}
              target="_blank"
              rel="noreferrer"
              className={`flex min-h-11 shrink-0 items-center rounded-full bg-brand px-4 text-sm font-bold text-white ${recPt.approx ? "outline-2 outline-dashed outline-offset-2 outline-brand" : ""}`}
            >
              {lang === "ko" ? "길찾기" : "Directions"}
            </a>
          )}
        </div>
        {d.kind === "none" && d.why !== "clear" && pct !== null && <p className="tnum mt-1 text-sm font-semibold text-ink-2">{t("m.pct", { p: pct })}</p>}
        <label className="mt-3 flex items-center gap-2 text-sm">
          <span className="shrink-0 font-semibold text-ink-2">{lang === "ko" ? "주차한 곳" : "Parked at"}</span>
          <select
            value={lot?.id ?? ""}
            onChange={(e) => chooseLot(e.target.value || null)}
            className="min-h-11 min-w-0 flex-1 rounded-full border border-line bg-canvas px-3 font-semibold text-ink"
          >
            <option value="">{lang === "ko" ? "선택 안 함 (안내판 기준)" : "Not set (nearest to sign)"}</option>
            {LOTS.map((l) => (
              <option key={l.id} value={l.id}>
                {lang === "ko" ? l.name : l.name_en}
                {l.approx ? (lang === "ko" ? " (위치 대략)" : " (approx.)") : ""}
              </option>
            ))}
          </select>
        </label>
        <p className="tnum mt-1 flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
          {nowT < 0 && <span>{lang === "ko" ? `종료 ${fc.sched_end_ts.slice(11, 16)} 예정 · 종료 직후 예상` : `Ends ${fc.sched_end_ts.slice(11, 16)} (planned) · forecast for right after`}</span>}
          {mock && <span className="rounded border border-line px-1.5 py-0.5">{lang === "ko" ? "샘플 데이터" : "Sample data"}</span>}
        </p>

        {/* mid: gate pills + mini curve */}
        <div role="radiogroup" aria-label={t("m.gate")} className="mt-5 flex gap-2 rounded-full bg-canvas p-1">
          {gates.map((g) => (
            <button
              key={g.id}
              type="button"
              role="radio"
              aria-checked={sel.id === g.id}
              onClick={() => setPick(g.id)}
              className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full text-sm font-bold ${sel.id === g.id ? "bg-white shadow-sm" : "text-ink-2"} ${g.id === recId ? "ring-2 ring-[#E5B800]" : ""}`}
            >
              {status[g.id] && <StatusMark status={status[g.id]!} size={11} />}
              <span className="whitespace-nowrap">{gateName(g.id, lang).replace(" Gate ", " ")}</span>
            </button>
          ))}
        </div>
        {selNow && (
          <div className="mt-3 flex items-end justify-between">
            <div>
              <StatusDot status={statusOf(selNow.max_wait_min)} lang={lang} className="text-sm" />
              <p className="tnum mt-1 text-[40px] font-bold leading-none">
                <span className="text-[16px] font-semibold">{lang === "ko" ? "최대 약 " : "up to "}</span>
                {lang === "ko" ? `${selNow.max_wait_min}분` : `~${selNow.max_wait_min} min`}
              </p>
            </div>
            {selLater && (
              <p className="tnum text-right text-sm font-semibold text-[#B45309]">
                {lang === "ko" ? "30분 뒤" : "+30 min"}
                <span className="block text-2xl">{lang === "ko" ? `최대 약 ${selLater.max_wait_min}분` : `up to about ${selLater.max_wait_min} min`}</span>
              </p>
            )}
          </div>
        )}
        <MiniCurve values={offs.map((o) => optionAt(sel.gate, o)?.max_wait_min ?? 0)} offsets={offs} curOff={curOff} status={selNow ? statusOf(selNow.max_wait_min) : "moderate"} />
        <p className="tnum text-[13px] text-ink-2">{lang === "ko" ? `남은 공연 차량 약 ${selNow?.remaining_cars ?? "–"}대` : `about ${selNow?.remaining_cars ?? "–"} show cars left`}</p>

        {/* full: while you wait */}
        <div className="mt-6 flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t("event.wait")}</h2>
          {city?.ok && at === null && (
            <span className="flex items-center gap-1.5 rounded-full bg-canvas px-3 py-1.5 text-[13px]">
              <span className="text-ink-2">{lang === "ko" ? "공원 인구" : "Park"}</span>
              <CrowdLevel level={city.congestion_level} lang={lang} />
              {city.population_time && <span className="tnum text-[11px] text-ink-2">{city.population_time.slice(11, 16)}</span>}
            </span>
          )}
        </div>
        <ul className="-mx-5 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2" aria-label={t("event.wait")}>
          {sorted.map((s) => {
            const mins = origin ? walkMinutes(origin, s) : null;

            return (
              <li key={s.id} className="w-[220px] shrink-0 snap-start overflow-hidden rounded-[20px] bg-canvas">
                <div className="relative h-[130px] bg-[#E2E9F4]">
                  {origin ? (
                    <ParkSketch
                      theme="light"
                      focus
                      title={lang === "en" ? s.name_en : s.name}
                      origin={{ id: "o", label: "", lat: origin.lat, lng: origin.lng }}
                      hereLabel=""
                      gates={[]}
                      spots={[{ id: s.id, label: "", lat: s.lat, lng: s.lng, approx: s.approx }]}
                      routeTo={s}
                      scale={2.2}
                      className="h-full w-full"
                    />
                  ) : null}
                  {mins !== null && (
                    <span className="tnum absolute bottom-2 left-2 rounded-full bg-white px-2.5 py-1 text-[13px] font-bold shadow-sm">
                      {lang === "ko" ? `도보 약 ${mins}분` : `~${mins} min walk`}
                    </span>
                  )}
                </div>
                <div className="p-3">
                  <p className="font-bold">{lang === "en" ? s.name_en : s.name}</p>
                  <p className="text-[13px] text-ink-2">
                    {lang === "en" ? s.open_note_en : s.open_note}
                    {s.id === "rose" && lang === "ko" && ROSE_NAMES.length > 0 && ` · ${ROSE_NAMES[Number(date.slice(8, 10)) % ROSE_NAMES.length]}`}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={locate} className="flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-semibold text-brand">
            ◎ {lang === "ko" ? "내 위치로" : "Use my location"}
          </button>
          {geoErr && <span className="text-[13px] text-ink-2">{lang === "ko" ? "위치 사용 불가" : "Location unavailable"}</span>}
        </div>
        {closed.length > 0 && (
          <details className="mt-3 text-sm">
            <summary className="flex min-h-11 cursor-pointer items-center text-ink-2">{t("m.closed", { n: closed.length })}</summary>
            <ul className="mt-1 flex flex-wrap gap-2">
              {closed.map((s) => (
                <li key={s.id} className="rounded-full border border-dashed border-line px-3 py-1 text-ink-2">
                  {lang === "en" ? s.name_en : s.name}
                </li>
              ))}
            </ul>
          </details>
        )}
        {links}
        <p className="mt-4 text-[11px] leading-relaxed text-ink-2">
          {lang === "ko"
            ? "출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr) · 한국체육산업개발(주) · 서울시 실시간 도시데이터 · © OpenStreetMap 기여자(ODbL)"
            : "Sources: KOPIS (www.kopis.or.kr) · KSPO & CO · Seoul real-time city data · © OpenStreetMap contributors (ODbL)"}
        </p>
      </Sheet>
    </div>
  );
}
