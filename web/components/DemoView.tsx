"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import cfg from "@/data/ops_config.json";
import { candidateGates, currentOffset, decide, gateName, screenById } from "@/lib/olflow";
import type { Forecast } from "@/lib/types";
import { fmtDate } from "@/lib/format";
import type { EventIndexItem } from "@/lib/types";
import { AT_MSG } from "@/lib/virtualTime";

// Judge-facing simulator: one virtual clock ("minutes after the show end") drives
// the signage, mobile and Ops screens, all rendered by their real pages in iframes.

const D = cfg.demo;
const SCENES = [
  { v: "", label: "자동" },
  { v: "gates-ko", label: "출구" },
  { v: "flow-ko", label: "흐름" },
  { v: "wait-ko", label: "기다리는 동안" },
  { v: "gates-en", label: "EN" },
];

function Frame({ src, w, h, scale, title, refCb }: { src: string; w: number; h: number; scale: number; title: string; refCb: (el: HTMLIFrameElement | null) => void }) {
  return (
    <div className="overflow-hidden rounded-[20px] bg-white shadow-sm ring-1 ring-line" style={{ width: Math.round(w * scale), height: Math.round(h * scale) }}>
      <iframe ref={refCb} title={title} src={src} width={w} height={h} style={{ transform: `scale(${scale})`, transformOrigin: "0 0", border: 0 }} />
    </div>
  );
}

export function DemoView({ events, defaultEvent }: { events: EventIndexItem[]; defaultEvent: string | null }) {
  const [eventId, setEventId] = useState(defaultEvent ?? events[0]?.event_id ?? "");
  const [at, setAt] = useState<number>(15);
  const [playing, setPlaying] = useState(false);
  const [scene, setScene] = useState("");
  const [srcAt, setSrcAt] = useState(15);
  const [fc, setFc] = useState<Forecast | null>(null);
  const [nudge, setNudge] = useState<{ rows: { label: string; value: number }[] } | null>(null);
  const frames = useRef<Set<HTMLIFrameElement>>(new Set());
  const atRef = useRef(at);

  useEffect(() => {
    try {
      const v = Number(new URLSearchParams(window.location.search).get("at"));
      if (Number.isFinite(v) && new URLSearchParams(window.location.search).has("at")) {
        const c = Math.max(D.from_min, Math.min(D.to_min, v));
        // eslint-disable-next-line react-hooks/set-state-in-effect -- read ?at= once
        setAt(c);
        setSrcAt(c);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const push = useCallback((v: number) => {
    atRef.current = v;
    frames.current.forEach((f) => {
      try {
        f.contentWindow?.postMessage({ type: AT_MSG, at: v }, window.location.origin);
      } catch {
        /* ignore */
      }
    });
  }, []);
  useEffect(() => push(at), [at, push]);

  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => setAt((a) => (a + D.step_min > D.to_min ? D.from_min : a + D.step_min)), D.play_interval_ms);
    return () => window.clearInterval(t);
  }, [playing]);

  // forecast of the demo event (timeline markers) and nudge numbers
  useEffect(() => {
    let cancelled = false;
    fetch(`/data/forecast/${eventId}.json`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Forecast>) : null))
      .then((j) => !cancelled && setFc(j))
      .catch(() => !cancelled && setFc(null));
    return () => {
      cancelled = true;
    };
  }, [eventId]);
  useEffect(() => {
    const pick = (m: unknown) => {
      const ns = m && typeof m === "object" ? (m as Record<string, unknown>).nudge_simulation : null;
      if (!ns || typeof ns !== "object") return null;
      const rows = Object.entries(ns as Record<string, Record<string, number>>)
        .map(([label, v]) => ({ label, value: Number(v?.peak_15min_reduction_pct) }))
        .filter((r) => Number.isFinite(r.value));
      return rows.length ? { rows } : null;
    };
    fetch("/data/metrics.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setNudge(pick(j)))
      .catch(() => setNudge(null));
  }, []);

  // where screen A's guidance changes along the timeline
  const markers: { t: number; label: string }[] = [];
  if (fc) {
    const scr = screenById("A");
    let prev = "";
    for (let t = D.from_min; t <= D.to_min; t += D.step_min) {
      const now = new Date(new Date(fc.sched_end_ts).getTime() + t * 60_000);
      const off = currentOffset(fc, now);
      if (off === null || !candidateGates(fc).length) continue;
      const d = decide(fc, off, "auto", scr?.gate_priority ?? null);
      const label = d.kind === "gate" ? `${gateName(d.gate)}${d.isMin ? " 추천" : ""}` : d.why === "clear" ? "원활" : "30분 뒤 출발";
      if (label !== prev) markers.push({ t, label });
      prev = label;
    }
  }

  const reg = (el: HTMLIFrameElement | null) => {
    if (!el) return;
    frames.current.add(el);
    el.onload = () => push(atRef.current);
  };

  // the current `at` is baked into each iframe src when it is (re)created; later changes go by postMessage
  const q = (path: string, extra: Record<string, string>) => `${path}?${new URLSearchParams({ event: eventId, at: String(srcAt), ...extra }).toString()}`;
  const pct = ((at - D.from_min) / (D.to_min - D.from_min)) * 100;
  const endPct = ((0 - D.from_min) / (D.to_min - D.from_min)) * 100;
  const label = at === 0 ? "공연 종료" : at < 0 ? `종료 ${-at}분 전` : `종료 +${at}분`;
  const ev = events.find((e) => e.event_id === eventId);

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0F1B2D] via-[#14244A] to-[#F5F7FA] to-[42%] pb-12">
      <header className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-4 px-6 pt-6 text-white">
        <Link href="/" className="text-lg font-bold">
          OLFLOW
        </Link>
        <span className="text-white/70">시연</span>
        <select
          value={eventId}
          onChange={(e) => {
            setSrcAt(at);
            setEventId(e.target.value);
          }} aria-label="공연" className="ml-auto h-10 max-w-[420px] truncate rounded-full bg-white/10 px-4 text-sm text-white ring-1 ring-white/30">
          {events.map((e) => (
            <option key={e.event_id} value={e.event_id} className="text-ink">
              {fmtDate(e.date, "ko")} · {e.title}
              {e.split === "test" ? " · 표본 외" : ""}
            </option>
          ))}
        </select>
      </header>

      {/* timeline bar */}
      <section aria-label="경과 시간" className="mx-auto mt-6 max-w-[1240px] px-6">
        <div className="flex items-center gap-4 rounded-full bg-white/10 p-2 pr-6 ring-1 ring-white/20 backdrop-blur">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "일시정지" : "재생"}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sign-hi text-sign"
          >
            {playing ? (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
                <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
                <path d="M7 4l13 8-13 8z" />
              </svg>
            )}
          </button>
          <div className="relative h-16 flex-1">
            <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-white/20" />
            <div className="absolute left-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-sign-hi" style={{ width: `${pct}%` }} />
            <div className="absolute top-0 h-full w-0.5 bg-white" style={{ left: `${endPct}%` }} aria-hidden />
            <span className="absolute -top-1 -translate-x-1/2 text-[11px] font-semibold text-white" style={{ left: `${endPct}%` }}>
              종료
            </span>
            {markers.map((m) => (
              <span key={m.t} className="pointer-events-none absolute top-[calc(50%+10px)] -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-sign" style={{ left: `${((m.t - D.from_min) / (D.to_min - D.from_min)) * 100}%` }}>
                {m.label}
              </span>
            ))}
            <input
              type="range"
              min={D.from_min}
              max={D.to_min}
              step={D.step_min}
              value={at}
              onChange={(e) => setAt(Number(e.target.value))}
              aria-label="공연 종료 후 경과 시간(분)"
              aria-valuetext={label}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span className="pointer-events-none absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow ring-4 ring-sign-hi" style={{ left: `${pct}%` }} />
          </div>
          <span className="tnum w-28 shrink-0 text-right text-lg font-bold text-white">{label}</span>
        </div>
      </section>

      <div className="mx-auto mt-8 grid max-w-[1240px] grid-cols-[minmax(0,1fr)_auto] gap-6 px-6">
        <figure>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <figcaption className="mr-2 font-bold text-white">① 현장 사이니지</figcaption>
            {SCENES.map((s) => (
              <button
                key={s.v}
                type="button"
                onClick={() => {
                  setSrcAt(at);
                  setScene(s.v);
                }}
                aria-pressed={scene === s.v}
                className={`h-8 rounded-full px-3 text-[13px] font-semibold ${scene === s.v ? "bg-white text-sign" : "bg-white/10 text-white ring-1 ring-white/30"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <Frame key={`s-${eventId}-${scene}`} refCb={reg} title="사이니지" src={q("/signage", { screen: "A", thumb: "1", ...(scene ? { scene } : {}) })} w={1920} h={1080} scale={0.47} />
        </figure>
        <figure>
          <figcaption className="mb-2 font-bold text-white">② QR 모바일</figcaption>
          <Frame key={`m-${eventId}`} refCb={reg} title="모바일" src={q("/m", { screen: "A", sheet: "1" })} w={375} h={812} scale={0.62} />
        </figure>
        <figure className="col-span-2">
          <figcaption className="mb-2 inline-block rounded-full bg-white px-3 py-1 font-bold text-ink shadow-sm">③ 운영자 콘솔</figcaption>
          <Frame key={`a-${eventId}`} refCb={reg} title="운영자 콘솔" src={q("/admin", { embed: "1" })} w={1440} h={900} scale={0.83} />
        </figure>
      </div>
      <section className="mx-auto mt-6 flex max-w-[1240px] flex-wrap items-center gap-6 px-6 text-[13px] text-ink">
        {nudge && (
          <div className="flex items-center gap-4 rounded-[20px] bg-white px-5 py-3 shadow-sm ring-1 ring-line">
            <span className="font-bold">분산 효과</span>
            {nudge.rows.map((r) => (
              <span key={r.label} className="tnum">
                {r.label} 늦게 출발 → 피크 <b>−{r.value}%</b>
              </span>
            ))}
          </div>
        )}
        {ev?.mock && <span className="rounded-full bg-[#FFF4E5] px-3 py-1 font-semibold text-[#B45309]">샘플 데이터</span>}
      </section>
    </div>
  );
}
