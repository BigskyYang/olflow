"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ExitChart } from "../ExitChart";
import { MetricsView } from "../MetricsView";
import { ParkMap, type MapPoints } from "../ParkMap";
import { ParkSketch, sketchGates, sketchLandmarks, sketchStations } from "../ParkSketch";
import { CrowdLevel, StatusDot } from "../StatusDot";
import { fmtDate, fmtNumber, fmtTime } from "@/lib/format";
import { translate, type DictKey } from "@/lib/i18n";
import {
  arrowFor,
  candidateGates,
  currentOffset,
  decide,
  defaultScenes,
  gateName,
  GATE_ORDER,
  OPS_CONFIG,
  offsetsOf,
  optionAt,
  inShowWindow,
  isMock,
  phaseOf,
  pickEvent,
  SCENE_IDS,
  SCREENS,
  statusOf,
  STATUS_COLOR_LIGHT,
  type Decision,
} from "@/lib/olflow";
import type {
  Arrow,
  EventIndexItem,
  Forecast,
  GateId,
  LiveCity,
  LiveParking,
  LiveWeather,
  OpsState,
  RecommendChoice,
  SceneConfig,
  SceneId,
  ScreenDef,
  ScreenSetting,
  Status,
} from "@/lib/types";
import { useNow } from "@/lib/useFeed";
import { useHeartbeats, useOpsState } from "@/lib/useOpsState";
import { useAt, virtualNow, withAt } from "@/lib/virtualTime";

// OLFLOW Ops — a fixed, no-scroll console.

const ARROW: Record<Arrow, string> = { up: "↑", left: "←", right: "→", none: "–" };
const CHOICE = (c: RecommendChoice) => (c === "auto" ? "자동 분배" : c === "off" ? "추천 끔" : `${gateName(c)} 지정`);
const SCENE_LABEL: Record<SceneId, string> = { gates: "출구", flow: "흐름", wait: "기다리는 동안" };
const ERR: Record<string, string> = {
  unauthorized: "운영자 코드 불일치 — 상단에서 다시 입력",
  network: "서버 연결 실패 — 네트워크 확인 후 재시도",
  store_unavailable: "상태 저장소 오류 — 잠시 후 재시도, 지속 시 무전 안내",
  bad_state: "요청 형식 오류 — 새로고침",
  bad_json: "요청 형식 오류 — 새로고침",
};
const errText = (c: string) => ERR[c] ?? (c.startsWith("http_5") ? ERR.store_unavailable : "알 수 없는 오류 — 새로고침");

type Tab = "board" | "signage" | "report" | "data";
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "board", label: "상황판", icon: <path d="M4 5h16v6H4zM4 13h7v6H4zM13 13h7v6h-7z" /> },
  { id: "signage", label: "사이니지", icon: <path d="M3 5h18v11H3zM9 19h6M12 16v3" /> },
  { id: "report", label: "리포트", icon: <path d="M4 19V5M4 19h16M8 15l4-5 3 3 5-6" /> },
  { id: "data", label: "데이터 상태", icon: <path d="M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /> },
];

function Info({ text }: { text: string }) {
  return (
    <span title={text} aria-label={text} role="img" className="ml-1 inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-ink-2 text-[10px] font-bold text-ink-2">
      i
    </span>
  );
}

function Pane({ title, right, children, className = "" }: { title?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`flex min-h-0 flex-col rounded-xl border border-line bg-white ${className}`}>
      {title && (
        <header className="flex h-9 shrink-0 items-center justify-between border-b border-line px-3 text-[13px] font-bold text-ink">
          <span className="flex items-center">{title}</span>
          {right}
        </header>
      )}
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    return (await (await fetch(url, { cache: "no-store" })).json()) as T;
  } catch {
    return null;
  }
}

function useLive() {
  const [parking, setParking] = useState<LiveParking | null>(null);
  const [city, setCity] = useState<LiveCity | null>(null);
  const [weather, setWeather] = useState<LiveWeather | null>(null);
  useEffect(() => {
    const load = () => {
      getJson<LiveParking>("/api/live/parking").then(setParking);
      getJson<LiveCity>("/api/live/citydata").then(setCity);
      getJson<LiveWeather>("/api/live/weather").then(setWeather);
    };
    load();
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, []);
  const cityAt = city?.ok && city.population_time ? new Date(`${city.population_time.replace(" ", "T")}:00+09:00`) : null;
  const wAt = weather?.ok
    ? new Date(`${weather.base_date.slice(0, 4)}-${weather.base_date.slice(4, 6)}-${weather.base_date.slice(6, 8)}T${weather.base_time.slice(0, 2)}:${weather.base_time.slice(2)}:00+09:00`)
    : null;
  return { parking, city, weather, cityAt, wAt };
}

function Stamp({ at, staleMin, now, className = "" }: { at: Date | null; staleMin: number; now: Date | null; className?: string }) {
  if (!at || Number.isNaN(at.getTime())) return null;
  const old = now ? (now.getTime() - at.getTime()) / 60_000 > staleMin : false;
  return <span className={`tnum text-[11px] ${old ? "text-[#9CA3AF] line-through" : "text-ink-2"} ${className}`}>{fmtTime(at.toISOString(), "ko")}</span>;
}

function Spark({ values, status }: { values: number[]; status: Status }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 96 + 2},${30 - (v / max) * 26}`).join(" ");
  return (
    <svg viewBox="0 0 100 32" className="h-8 w-24" aria-hidden>
      <polyline points={pts} fill="none" stroke={STATUS_COLOR_LIGHT[status]} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Thumb({ src, w, title, dashed }: { src: string; w: number; title: string; dashed?: boolean }) {
  const s = w / 1920;
  return (
    <div className={`relative shrink-0 overflow-hidden rounded-lg bg-sign ${dashed ? "outline-2 outline-dashed outline-[#B45309]" : ""}`} style={{ width: w, height: Math.round(1080 * s) }}>
      <iframe
        title={title}
        src={src}
        width={1920}
        height={1080}
        tabIndex={-1}
        style={{ transform: `scale(${s})`, transformOrigin: "0 0", border: 0, pointerEvents: "none" }}
      />
    </div>
  );
}

const PHASE_LABEL = { before: "공연 전", during: "공연 중", exiting: "퇴장 진행 중", after: "종료" } as const;

export function AdminDashboard({ events, points }: { events: EventIndexItem[]; points: MapPoints }) {
  const sp = useSearchParams();
  const embed = sp.get("embed") === "1";
  const [fast, setFast] = useState(true);
  const ops = useOpsState(fast);
  const realNow = useNow(15_000);
  const at = useAt();
  const hb = useHeartbeats(ops.mode, ops.state.updated_at, fast);
  const live = useLive();
  const [tab, setTab] = useState<Tab>("board");
  const [viewId, setViewId] = useState<string | null>(
    sp.get("event") && events.some((e) => e.event_id === sp.get("event")) ? sp.get("event") : null,
  );
  // default: the nearest upcoming / in-progress show (client clock)
  useEffect(() => {
    if (viewId) return;
    const id = window.setTimeout(() => setViewId(pickEvent(events, new Date())?.event_id ?? events[events.length - 1]?.event_id ?? null), 0);
    return () => window.clearTimeout(id);
  }, [viewId, events]);
  const [fcs, setFcs] = useState<Record<string, Forecast>>({});
  const [passcode, setPasscodeState] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, ScreenSetting>>({});
  const [drawer, setDrawer] = useState<string | null>(null);
  const [selScreen, setSelScreen] = useState<string>(SCREENS[0]?.id ?? "A");
  const [tour, setTour] = useState<number | null>(null);
  const onDialog = useRef<HTMLDialogElement>(null);
  const offDialog = useRef<HTMLDialogElement>(null);

  // session passcode + first-run tour
  useEffect(() => {
    try {
      const v = window.sessionStorage.getItem("olflow.ops.code");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore
      if (v) setPasscodeState(v);
      if (!embed && window.localStorage.getItem("olflow.ops.tour") !== "done") setTour(0);
    } catch {
      /* ignore */
    }
  }, [embed]);
  const setPasscode = (v: string) => {
    setPasscodeState(v);
    try {
      window.sessionStorage.setItem("olflow.ops.code", v);
    } catch {
      /* ignore */
    }
  };
  const closeTour = () => {
    setTour(null);
    try {
      window.localStorage.setItem("olflow.ops.tour", "done");
    } catch {
      /* ignore */
    }
  };

  // Load forecasts lazily: the selected event, the events bound to screens, the nearest upcoming one,
  // and out-of-sample shows (report tab). 279 files are never fetched at once.
  const neededIds = useMemo(() => {
    const ids = new Set<string>();
    if (viewId) ids.add(viewId);
    for (const s of SCREENS) {
      const e = ops.state.screens[s.id]?.event_id;
      if (e) ids.add(e);
    }
    const near = realNow ? pickEvent(events, realNow) : null;
    if (near) ids.add(near.event_id);
    events.filter((e) => e.split === "test").slice(0, 30).forEach((e) => ids.add(e.event_id));
    return [...ids].sort();
  }, [viewId, ops.state.screens, events, realNow]);
  const neededKey = neededIds.join(",");
  useEffect(() => {
    let cancelled = false;
    const missing = neededKey.split(",").filter((id) => id && !fcs[id]);
    if (!missing.length) return;
    Promise.all(missing.map((id) => getJson<Forecast>(`/data/forecast/${id}.json`))).then((list) => {
      if (cancelled) return;
      setFcs((prev) => {
        const m = { ...prev };
        list.forEach((f) => f && f.event_id && (m[f.event_id] = f));
        return m;
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fcs read only to skip loaded ids
  }, [neededKey]);

  // keyboard: 1–4 switch tabs (never for emergency), Esc closes drawer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && ["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName)) return;
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") setDrawer(null);
      const n = Number(e.key);
      if (n >= 1 && n <= 4 && !e.ctrlKey && !e.metaKey && !e.altKey) setTab(TABS[n - 1].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const evById = useMemo(() => new Map(events.map((e) => [e.event_id, e])), [events]);
  const ev = viewId ? (evById.get(viewId) ?? null) : null;
  const fc = viewId ? (fcs[viewId] ?? null) : null;
  const now = virtualNow(realNow, fc?.sched_end_ts, at);
  const off = fc && now ? currentOffset(fc, now) : null;
  const nowT = fc && now ? (now.getTime() - new Date(fc.sched_end_ts).getTime()) / 60_000 : null;
  const phase = ev && fc && now ? phaseOf(ev.event_id, fc.sched_end_ts, now) : null;
  const inWin = !!(fc && now && inShowWindow(fc.event_id, fc.sched_end_ts, now));
  useEffect(() => {
    const id = window.setTimeout(() => setFast(inWin), 0);
    return () => window.clearTimeout(id);
  }, [inWin]);
  const mock = isMock(fc);
  const demoMode = at !== null;

  const evaluate = (screen: ScreenDef, s: ScreenSetting): { ev: EventIndexItem | null; off: number | null; d: Decision | null } => {
    // same event as the screen thumbnail: the screen's bound event, else the one selected here
    const evId = s.event_id ?? viewId;
    const e = evId ? (evById.get(evId) ?? null) : realNow ? pickEvent(events, realNow) : null;
    const f = e ? (fcs[e.event_id] ?? null) : null;
    const vn = virtualNow(realNow, f?.sched_end_ts, at);
    const o = f && vn ? currentOffset(f, vn) : null;
    return { ev: e, off: o, d: f && o !== null ? decide(f, o, s.recommend, screen.gate_priority) : null };
  };
  const decisionShort = (d: Decision | null, screen?: ScreenDef) =>
    !d
      ? "예보 없음"
      : d.kind === "gate"
        ? screen && screen.gate_priority[0] && d.gate !== screen.gate_priority[0]
          ? `우선 ${gateName(screen.gate_priority[0])} → 지금 ${gateName(d.gate)}`
          : d.isMin
            ? `${gateName(d.gate)} 추천`
            : `${gateName(d.gate)} 안내 · 이 근처`
        : d.why === "busy" ? "추천 없음 · 붐빔" : d.why === "similar" ? "추천 없음 · 차이 작음" : d.why === "clear" ? "지금 출발해도 원활" : "추천 끔";

  const get = (id: string): ScreenSetting => draft[id] ?? ops.state.screens[id];
  const sameScenes = (a?: SceneConfig, b?: SceneConfig) => JSON.stringify(a ?? defaultScenes()) === JSON.stringify(b ?? defaultScenes());
  const dirty = (id: string) => {
    const a = get(id);
    const b = ops.state.screens[id];
    return a.recommend !== b.recommend || a.event_id !== b.event_id || !sameScenes(a.scenes, b.scenes);
  };
  const setD = (id: string, patch: Partial<ScreenSetting>) => setDraft((d) => ({ ...d, [id]: { ...get(id), ...patch } }));
  const dirtyIds = SCREENS.filter((s) => dirty(s.id)).map((s) => s.id);

  async function publish(next: OpsState) {
    const err = await ops.publish(next, passcode || undefined);
    setMsg(err ? errText(err) : null);
    return !err;
  }
  async function approve(ids: string[]) {
    const atIso = new Date().toISOString();
    const screens = { ...ops.state.screens };
    for (const id of ids) {
      const c = ops.state.screens[id];
      const d = get(id);
      screens[id] = { ...d, approved_at: atIso, previous: { recommend: c.recommend, event_id: c.event_id, approved_at: c.approved_at, scenes: c.scenes } };
    }
    if (await publish({ ...ops.state, screens }))
      setDraft((d) => {
        const n = { ...d };
        ids.forEach((id) => delete n[id]);
        return n;
      });
  }
  async function revert(id: string) {
    const c = ops.state.screens[id];
    if (!c.previous) return;
    const screens = {
      ...ops.state.screens,
      [id]: { ...c.previous, approved_at: new Date().toISOString(), previous: { recommend: c.recommend, event_id: c.event_id, approved_at: c.approved_at, scenes: c.scenes } },
    };
    if (await publish({ ...ops.state, screens }))
      setDraft((d) => {
        const n = { ...d };
        delete n[id];
        return n;
      });
  }
  async function setEmergency(on: boolean) {
    const t = new Date().toISOString();
    await publish({ ...ops.state, emergency: on, emergency_since: on ? t : null, emergency_log: [...ops.state.emergency_log, { on, at: t }].slice(-10) });
  }

  // ---- derived for board ----
  const gates = fc ? candidateGates(fc) : [];
  // Same function the signage uses: what each screen would show for this event now.
  const screenGuide = SCREENS.map((s) => ({ s, d: fc && off !== null ? decide(fc, off, ops.state.screens[s.id]?.recommend ?? "auto", s.gate_priority) : null }));
  const guideFor = (g: GateId) => screenGuide.filter((x) => x.d?.kind === "gate" && x.d.gate === g);
  const bestGate = screenGuide.find((x) => x.d?.kind === "gate" && x.d.isMin)?.d;
  const recId: GateId | null = bestGate?.kind === "gate" ? bestGate.gate : null;
  const gStatus: Partial<Record<GateId, Status>> = {};
  if (fc && off !== null) for (const g of gates) {
    const o = optionAt(g.gate, off);
    if (o) gStatus[g.id] = statusOf(o.max_wait_min);
  }
  const minsOld = (d: Date | null) => (d && realNow ? (realNow.getTime() - d.getTime()) / 60_000 : 0);
  const staleLive =
    !demoMode &&
    ((live.parking?.ok && minsOld(new Date(live.parking.fetched_at)) > OPS_CONFIG.live_value_stale_min) ||
      minsOld(live.cityAt) > OPS_CONFIG.city_value_stale_min ||
      minsOld(live.wAt) > OPS_CONFIG.weather_value_stale_min);
  // Thumbnails show the event each screen broadcasts (or the one selected here).
  const thumbSrc = (id: string, extra = "") => {
    const evId = ops.state.screens[id]?.event_id ?? viewId;
    return withAt(`/signage?screen=${id}&thumb=1${evId ? `&event=${evId}` : ""}${extra}`, at);
  };
  const onAir = hb.status.filter((x) => x.alive).length;
  // herding: N+ screens currently guiding to the same gate (same calculation as the strip)
  const guideCount = new Map<GateId, number>();
  if (!ops.state.emergency)
    for (const s of SCREENS) {
      const d = evaluate(s, ops.state.screens[s.id]).d;
      if (d?.kind === "gate") guideCount.set(d.gate, (guideCount.get(d.gate) ?? 0) + 1);
    }
  const herd = [...guideCount.entries()].filter(([, n]) => n >= OPS_CONFIG.recommend.herding_warn_screens).sort((a, b) => b[1] - a[1])[0] ?? null;
  const herdChip = herd ? (
    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[#FFF4E5] px-3 py-1 font-bold text-[#B45309]" title="같은 출구를 여러 화면이 안내 중">
      쏠림 주의 · {gateName(herd[0])} {herd[1]}화면
    </span>
  ) : null;

  const log = ops.state.emergency_log.slice(-3).reverse();

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-[13px] text-ink min-[1280px]:h-screen min-[1280px]:overflow-hidden">
      <p className="bg-[#FFF4E5] px-4 py-2 text-sm min-[1280px]:hidden">데스크톱 화면(가로 1280px 이상)에서 사용하세요.</p>

      {/* status bar */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-white px-4 2xl:gap-4">
        <h1 className="shrink-0 whitespace-nowrap text-base font-bold text-brand">OLFLOW Ops</h1>
        <span className="h-6 w-px bg-line" aria-hidden />
        <select
          value={viewId ?? ""}
          onChange={(e) => setViewId(e.target.value)}
          aria-label="공연"
          className="h-9 min-w-[140px] max-w-[340px] shrink truncate rounded-full border border-line bg-canvas px-3 font-semibold"
        >
          {events.map((e) => (
            <option key={e.event_id} value={e.event_id}>
              {fmtDate(e.date, "ko")} · {e.title}
            </option>
          ))}
        </select>
        {phase && (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-brand-soft px-3 py-1 font-semibold text-brand">
            <span aria-hidden className={`h-2 w-2 rounded-full ${phase.phase === "exiting" ? "bg-[#C2410C]" : "bg-brand"}`} />
            {PHASE_LABEL[phase.phase]}
            {phase.phase === "exiting" && ` · 종료 +${phase.sinceEnd}분`}
            {phase.phase === "during" && ` · 종료 ${-phase.sinceEnd}분 전`}
            {at !== null && " · 시연"}
          </span>
        )}
        <span className={`ml-auto inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 font-bold ${onAir < hb.total || hb.applied < hb.total ? "bg-[#FFF4E5] text-[#B45309]" : "bg-[#E8F5EC] text-[#15803D]"}`}>
          송출 {onAir}/{hb.total} · 수신 {hb.applied}/{hb.total}
        </span>
        {herdChip}
        {demoMode ? (
          <span className="rounded-full bg-canvas px-3 py-1 font-semibold text-ink-2">시연 모드 · 실시간 값 숨김</span>
        ) : (
        <dl className="flex items-center gap-3 whitespace-nowrap 2xl:gap-5">
          <div className="flex items-baseline gap-1.5">
            <dt className="text-ink-2">주차</dt>
            <dd className="tnum font-bold">{live.parking?.ok ? `${fmtNumber(live.parking.parking_sum, "ko")}대` : "—"}</dd>
            {live.parking?.ok && <Stamp at={new Date(live.parking.fetched_at)} staleMin={OPS_CONFIG.live_value_stale_min} now={realNow} className="hidden 2xl:inline" />}
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="text-ink-2">공원 인구</dt>
            <dd className="font-bold">{live.city?.ok ? <CrowdLevel level={live.city.congestion_level} /> : "—"}</dd>
            <Stamp at={live.cityAt} staleMin={OPS_CONFIG.city_value_stale_min} now={realNow} className="hidden 2xl:inline" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="text-ink-2">날씨</dt>
            <dd className="tnum font-bold">
              {live.weather?.ok ? `${live.weather.temp_c ?? "–"}° ${live.weather.precip_type ? translate("ko", `live.pty.${live.weather.precip_type}` as DictKey) : ""}` : "—"}
            </dd>
            <Stamp at={live.wAt} staleMin={OPS_CONFIG.weather_value_stale_min} now={realNow} className="hidden 2xl:inline" />
          </div>
        </dl>
        )}
        {ops.authRequired && (
          <input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="운영자 코드" aria-label="운영자 코드" className="h-9 w-28 rounded-md border border-line px-2" autoComplete="off" />
        )}
        <button
          type="button"
          onClick={() => onDialog.current?.showModal()}
          disabled={ops.state.emergency}
          className={`h-10 shrink-0 whitespace-nowrap rounded-md px-4 font-bold ${ops.state.emergency ? "border border-danger bg-white text-danger" : "bg-danger text-white hover:bg-[#B80012]"}`}
        >
          {ops.state.emergency ? "비상 모드 켜짐" : "비상 모드"}
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* icon rail */}
        <nav aria-label="탭" className="flex w-16 shrink-0 flex-col items-center gap-2 border-r border-line bg-white py-3">
          {TABS.map((t, i) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-pressed={tab === t.id}
              title={`${t.label} (${i + 1})`}
              className={`flex h-12 w-12 flex-col items-center justify-center rounded-xl ${tab === t.id ? "bg-brand text-white" : "text-ink-2 hover:bg-canvas"}`}
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                {t.icon}
              </svg>
              <span className="mt-0.5 text-[10px] leading-none">{t.label.slice(0, 4)}</span>
            </button>
          ))}
        </nav>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3">
          {ops.state.emergency && (
            <div role="alert" className="on-dark flex shrink-0 items-center justify-between gap-3 rounded-xl bg-danger px-4 py-2 text-white">
              <p className="font-bold">
                비상 모드 · 전 화면 &apos;안내 요원의 지시에 따라 주세요&apos;
                <span className="tnum ml-3 font-normal">
                  전환 확인 {hb.applied}/{hb.total}
                  {ops.state.emergency_since ? ` · 켜짐 ${fmtTime(ops.state.emergency_since, "ko")}` : ""}
                </span>
              </p>
              <button type="button" onClick={() => offDialog.current?.showModal()} className="h-9 rounded-md border-2 border-white px-3 font-bold">
                해제…
              </button>
            </div>
          )}
          {msg && (
            <p role="alert" className="shrink-0 rounded-lg bg-[#FDECEE] px-3 py-1.5 text-danger">
              {msg}
            </p>
          )}

          {tab === "board" && (
            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto] gap-3">
              {/* map with floating gate tiles */}
              <section className="relative min-h-0 overflow-hidden rounded-xl border border-line bg-[#EEF2F8]">
                <div className="absolute inset-0 pl-[230px]">
                  <ParkSketch
                    theme="light"
                    title="출구·화면 위치"
                    gates={sketchGates("ko", gStatus, recId)}
                    landmarks={sketchLandmarks("ko", ev ? [ev.venue_code] : ["KSPO_DOME"])}
                    stations={sketchStations("ko")}
                    screens={SCREENS.map((s) => ({ id: s.id, label: s.id, lat: s.lat, lng: s.lng, approx: s.approx }))}
                    route={false}
                    scale={1.1}
                    className="h-full w-full"
                  />
                </div>
                <ul className="absolute bottom-3 left-3 top-3 flex w-[220px] flex-col gap-2">
                  {gates.map((g) => {
                    const o = off !== null ? optionAt(g.gate, off) : null;
                    const later = off !== null ? optionAt(g.gate, off + 30) : null;
                    const st = o ? statusOf(o.max_wait_min) : null;
                    const rec = g.id === recId;
                    return (
                      <li key={g.id} className={`flex flex-1 flex-col justify-between rounded-xl bg-white/95 p-3 shadow-sm ${rec ? "ring-2 ring-[#E5B800]" : "ring-1 ring-line"}`}>
                        <div className="flex items-center justify-between">
                          <span className="text-[15px] font-bold">{gateName(g.id)}</span>
                          <span className="flex items-center gap-1">
                            {guideFor(g.id).map((x) => (
                              <span key={x.s.id} title={`${x.s.name} 안내`} className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${x.d?.kind === "gate" && x.d.isMin ? "bg-sign text-sign-hi" : "ring-1 ring-[#E5B800]"}`}>
                                {x.s.id}
                              </span>
                            ))}
                            {st && <StatusDot status={st} />}
                          </span>
                        </div>
                        <div className="flex items-end justify-between">
                          <span className="tnum text-[34px] font-bold leading-none"><span className="text-[13px] font-semibold text-ink-2">{nowT !== null && nowT < 0 ? "종료 직후 예상 · 최대 " : "최대 "}</span>{o ? `${o.max_wait_min}` : "–"}<span className="text-[15px]">분</span></span>
                          {st && <Spark values={offsetsOf(fc!).map((x) => optionAt(g.gate, x)?.max_wait_min ?? 0)} status={st} />}
                        </div>
                        <div className="tnum flex items-center justify-between text-ink-2">
                          <span>{`${Math.round(g.gate.share * 100)}% · ${g.gate.sat_rate_per_min}/분`}</span>
                          <span>{later ? `+30분 → ${later.max_wait_min}분` : ""}</span>
                        </div>
                      </li>
                    );
                  })}
                  {!gates.length && <li className="rounded-xl bg-white p-3 text-ink-2">예보 없음</li>}
                </ul>
              </section>

              <Pane
                title={
                  <>
                    퇴장 예보
                    <Info text="예정 종료 기준 15분 출차 대수 · 띠 = 예측 구간 10~90%" />
                  </>
                }
                right={
                  mock ? (
                    <span className="rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[11px] font-semibold text-[#B45309]">목업</span>
                  ) : fc?.out_of_sample ? (
                    <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand">표본 외 검증</span>
                  ) : null
                }
              >
                <div className="h-full p-2">{fc ? <ExitChart bins={fc.bins} nowT={nowT} height="h-full" table={false} mock={mock} /> : <p className="p-3 text-ink-2">–</p>}</div>
              </Pane>

              {/* broadcast strip */}
              <section className="col-span-2 flex items-stretch gap-3 overflow-hidden rounded-xl border border-line bg-white p-2" aria-label="송출 화면">
                {herd && <div className="flex shrink-0 items-center px-1">{herdChip}</div>}
                {SCREENS.map((s) => {
                  const r = evaluate(s, ops.state.screens[s.id]);
                  const beat = hb.status.find((x) => x.id === s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setDrawer(s.id)}
                      className={`flex flex-1 items-center gap-3 rounded-lg p-1.5 text-left hover:bg-canvas ${drawer === s.id ? "bg-brand-soft" : ""}`}
                    >
                      <Thumb src={thumbSrc(s.id)} w={192} title={`${s.name} 송출 화면`} />
                      <span className="min-w-0">
                        <span className="block font-bold">{s.name}</span>
                        <span className="block truncate text-ink-2">{ops.state.emergency ? "비상 화면" : decisionShort(r.d, s)}</span>
                        <span className={`mt-1 inline-flex items-center gap-1 text-[12px] ${beat?.applied ? "text-[#15803D]" : "text-ink-2"}`}>
                          <span aria-hidden className={`h-2 w-2 rounded-full ${beat?.applied ? "bg-[#15803D]" : "bg-[#9CA3AF]"}`} />
                          {beat?.applied ? "수신" : beat?.alive ? "이전 설정" : "수신 없음"}
                        </span>
                        {dirty(s.id) && <span className="ml-2 text-[12px] font-semibold text-[#B45309]">미송출</span>}
                      </span>
                    </button>
                  );
                })}
              </section>
            </div>
          )}

          {tab === "signage" && (
            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-3">
              <Pane
                title="화면"
                right={
                  <button type="button" disabled={!dirtyIds.length} onClick={() => approve(dirtyIds)} className="h-7 rounded-md bg-brand px-3 text-[12px] font-semibold text-white disabled:opacity-40">
                    일괄 승인{dirtyIds.length ? ` ${dirtyIds.length}` : ""}
                  </button>
                }
              >
                <table className="tnum w-full text-left">
                  <thead className="text-[12px] text-ink-2">
                    <tr className="border-b border-line">
                      <th className="px-3 py-2 font-normal">화면</th>
                      <th className="py-2 font-normal">공간</th>
                      <th className="py-2 font-normal">안내</th>
                      <th className="py-2 font-normal">공연</th>
                      <th className="py-2 font-normal">수신</th>
                      <th className="px-3 py-2 font-normal">승인</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SCREENS.map((s) => {
                      const p = ops.state.screens[s.id];
                      const beat = hb.status.find((x) => x.id === s.id);
                      return (
                        <tr key={s.id} onClick={() => setSelScreen(s.id)} className={`cursor-pointer border-b border-line ${selScreen === s.id ? "bg-brand-soft" : "hover:bg-canvas"}`}>
                          <td className="px-3 py-2 font-bold">
                            {s.name}
                            {dirty(s.id) && <span className="ml-1 text-[11px] text-[#B45309]">●</span>}
                          </td>
                          <td>{s.space === "vehicle" ? "차로" : "보행"}</td>
                          <td>{CHOICE(p.recommend)}</td>
                          <td className="max-w-[120px] truncate">{p.event_id ? (evById.get(p.event_id)?.title ?? "") : "자동"}</td>
                          <td>{beat?.applied ? "●" : "○"}</td>
                          <td className="px-3">{p.approved_at ? fmtTime(p.approved_at, "ko") : "기본"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Pane>
              {(() => {
                const s = SCREENS.find((x) => x.id === selScreen) ?? SCREENS[0];
                const cur = get(s.id);
                const sc = cur.scenes ?? defaultScenes();
                const setSc = (patch: Partial<SceneConfig>) => setD(s.id, { scenes: { ...sc, ...patch } });
                const move = (i: number, d: number) => {
                  const o = [...sc.order];
                  const j = i + d;
                  if (j < 0 || j >= o.length) return;
                  [o[i], o[j]] = [o[j], o[i]];
                  setSc({ order: o });
                };
                return (
                  <Pane title={s.name} right={<span className="text-ink-2">{s.location}</span>}>
                    <div className="grid h-full grid-cols-[480px_minmax(0,1fr)] gap-4 p-3">
                      <div className="flex min-h-0 flex-col gap-2">
                        <Thumb src={thumbSrc(s.id)} w={480} title={`${s.name} 미리보기`} />
                        <p className="mt-1 text-[12px] font-semibold text-ink-2">화살표</p>
                        {s.space === "vehicle" ? (
                          <p className="tnum flex gap-4">
                            {GATE_ORDER.map((g) => (
                              <span key={g}>
                                {gateName(g)} {ARROW[arrowFor(s, g)]}
                              </span>
                            ))}
                          </p>
                        ) : (
                          <p>보행 공간 · 차량 픽토그램</p>
                        )}
                      </div>
                      <div className="flex flex-col gap-3">
                        <label className="block">
                          <span className="mb-1 block text-[12px] text-ink-2">안내 출구</span>
                          <select value={cur.recommend} onChange={(e) => setD(s.id, { recommend: e.target.value as RecommendChoice })} className="h-9 w-full rounded-md border border-line bg-white px-2">
                            {(["auto", ...GATE_ORDER, "off"] as RecommendChoice[]).map((c) => (
                              <option key={c} value={c}>
                                {CHOICE(c)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <fieldset>
                          <legend className="mb-1 text-[12px] text-ink-2">장면 순서 · 초</legend>
                          <ol className="space-y-1">
                            {sc.order.map((id, i) => (
                              <li key={id} className="flex items-center gap-1">
                                <span className="w-24 font-semibold">{SCENE_LABEL[id]}</span>
                                <input
                                  type="number"
                                  min={3}
                                  max={60}
                                  value={sc.durations[id]}
                                  onChange={(e) => setSc({ durations: { ...sc.durations, [id]: Number(e.target.value) || 3 } })}
                                  aria-label={`${SCENE_LABEL[id]} 초`}
                                  className="tnum h-8 w-14 rounded border border-line px-1"
                                />
                                <button type="button" onClick={() => move(i, -1)} aria-label="위로" className="h-8 w-8 rounded border border-line">
                                  ↑
                                </button>
                                <button type="button" onClick={() => move(i, 1)} aria-label="아래로" className="h-8 w-8 rounded border border-line">
                                  ↓
                                </button>
                              </li>
                            ))}
                          </ol>
                          {SCENE_IDS.filter((id) => !sc.order.includes(id)).map((id) => (
                            <button key={id} type="button" onClick={() => setSc({ order: [...sc.order, id] })} className="mt-1 text-brand underline">
                              + {SCENE_LABEL[id]}
                            </button>
                          ))}
                        </fieldset>
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={sc.english} onChange={(e) => setSc({ english: e.target.checked })} className="h-4 w-4" />
                          영어 장면
                        </label>
                        <div className="mt-auto flex flex-wrap gap-2">
                          <button type="button" disabled={!dirty(s.id)} onClick={() => approve([s.id])} className="h-9 rounded-md bg-brand px-3 font-semibold text-white disabled:opacity-40">
                            승인
                          </button>
                          <button type="button" disabled={!ops.state.screens[s.id].previous} onClick={() => revert(s.id)} className="h-9 rounded-md border border-line px-3 disabled:opacity-40">
                            되돌리기
                          </button>
                        </div>
                      </div>
                    </div>
                  </Pane>
                );
              })()}
            </div>
          )}

          {tab === "report" && (
            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-3">
              {(() => {
                const tests = events.filter((e) => e.split === "test" && fcs[e.event_id]);
                const tf = tests.length ? fcs[(tests.find((e) => e.event_id === viewId) ?? tests[0]).event_id] : null;
                return (
                  <Pane title={<>예측 vs 실측 <Info text="학습에 쓰지 않은 2025년 7월 공연(표본 외)" /></>} right={tf ? <span className="flex items-center gap-2 truncate text-ink-2">{isMock(tf) && <span className="rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[11px] font-semibold text-[#B45309]">목업 · 실측(예시)</span>}{tf.title}</span> : null}>
                    <div className="h-full p-2">{tf ? <ExitChart bins={tf.bins} height="h-full" table={false} mock={isMock(tf)} /> : <p className="p-3 text-ink-2">검증 공연 없음</p>}</div>
                  </Pane>
                );
              })()}
              <Pane title="지표 · 넛지">
                <div className="h-full overflow-auto p-3">
                  <ReportMetrics />
                </div>
              </Pane>
            </div>
          )}

          {tab === "data" && (
            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
              <Pane title="데이터 상태">
                <table className="tnum w-full text-left">
                  <thead className="text-[12px] text-ink-2">
                    <tr className="border-b border-line">
                      <th className="px-3 py-2 font-normal">출처</th>
                      <th className="py-2 font-normal">값</th>
                      <th className="py-2 font-normal">기준</th>
                      <th className="px-3 py-2 font-normal">상태</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { n: "실시간 주차", v: live.parking?.ok ? `${fmtNumber(live.parking.parking_sum, "ko")}대` : "—", t: live.parking?.ok ? new Date(live.parking.fetched_at) : null, ok: live.parking?.ok },
                      { n: "서울 도시데이터", v: live.city?.ok ? live.city.congestion_level : "—", t: live.cityAt, ok: live.city?.ok },
                      { n: "기상청 초단기실황", v: live.weather?.ok ? `${live.weather.temp_c ?? "–"}°C` : "—", t: live.wAt, ok: live.weather?.ok },
                      { n: "예보 파일", v: `${events.length}개 공연 · 선택 공연 ${fc ? "로드됨" : "없음"}`, t: null, ok: !!fc },
                      { n: "운영 상태", v: ops.mode === "shared" ? "서버 공유" : ops.mode === "demo" ? "브라우저(데모)" : "…", t: ops.state.updated_at ? new Date(ops.state.updated_at) : null, ok: ops.mode !== "loading" },
                      { n: "화면 수신", v: `${hb.applied}/${hb.total}`, t: null, ok: hb.applied === hb.total },
                    ].map((r) => (
                      <tr key={r.n} className="border-b border-line">
                        <td className="px-3 py-2 font-semibold">{r.n}</td>
                        <td>{r.v}</td>
                        <td>{r.t ? fmtTime(r.t.toISOString(), "ko") : "–"}</td>
                        <td className="px-3">
                          <span className={`inline-flex items-center gap-1 ${r.ok ? "text-[#15803D]" : "text-[#C2410C]"}`}>
                            <span aria-hidden className={`h-2 w-2 rounded-full ${r.ok ? "bg-[#15803D]" : "bg-[#C2410C]"}`} />
                            {r.ok === undefined ? "확인 중" : r.ok ? "정상" : "확인 필요"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Pane>
              <div className="min-h-0 overflow-hidden [&>section]:h-full">
                <ParkMap points={points} spots={[]} venueCode={ev?.venue_code} title="지도" />
              </div>
            </div>
          )}
        </main>

        {/* edit drawer */}
        {drawer &&
          (() => {
            const s = SCREENS.find((x) => x.id === drawer)!;
            const cur = get(s.id);
            const pub = ops.state.screens[s.id];
            const r = evaluate(s, cur);
            const q = new URLSearchParams({ screen: s.id, preview: "1", recommend: cur.recommend });
            if (r.ev) q.set("event", r.ev.event_id);
            return (
              <aside aria-label={`${s.name} 편집`} className="flex w-[440px] shrink-0 flex-col gap-3 overflow-hidden border-l border-line bg-white p-4 shadow-lg">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">{s.name}</h2>
                  <button type="button" onClick={() => setDrawer(null)} aria-label="닫기" className="h-8 w-8 rounded-full hover:bg-canvas">
                    ✕
                  </button>
                </div>
                <label className="block">
                  <span className="mb-1 block text-[12px] text-ink-2">안내 출구</span>
                  <select value={cur.recommend} onChange={(e) => setD(s.id, { recommend: e.target.value as RecommendChoice })} className="h-9 w-full rounded-md border border-line px-2">
                    {(["auto", ...GATE_ORDER, "off"] as RecommendChoice[]).map((c) => (
                      <option key={c} value={c}>
                        {CHOICE(c)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[12px] text-ink-2">송출 공연</span>
                  <select value={cur.event_id ?? ""} onChange={(e) => setD(s.id, { event_id: e.target.value || null })} className="h-9 w-full rounded-md border border-line px-2">
                    <option value="">자동(가장 가까운 공연)</option>
                    {events.map((e) => (
                      <option key={e.event_id} value={e.event_id}>
                        {fmtDate(e.date, "ko")} · {e.title}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="font-semibold">{decisionShort(r.d, s)}</p>
                <div className="flex flex-col gap-2">
                  <span className="text-[12px] text-ink-2">현재 송출</span>
                  <Thumb src={thumbSrc(s.id)} w={400} title={`${s.name} 현재 송출`} />
                  {dirty(s.id) && (
                    <>
                      <span className="text-[12px] font-semibold text-[#B45309]">변경안 · 미송출</span>
                      <Thumb src={withAt(`/signage?${q.toString()}`, at)} w={400} title={`${s.name} 변경안`} dashed />
                    </>
                  )}
                </div>
                <div className="mt-auto flex flex-wrap gap-2">
                  <button type="button" disabled={!dirty(s.id)} onClick={() => approve([s.id])} className="h-10 rounded-md bg-brand px-4 font-semibold text-white disabled:opacity-40">
                    송출 승인
                  </button>
                  <button type="button" disabled={!pub.previous} onClick={() => revert(s.id)} className="h-10 rounded-md border border-line px-3 disabled:opacity-40">
                    직전 설정으로
                  </button>
                  {dirty(s.id) && (
                    <button type="button" onClick={() => setDraft((d) => ({ ...d, [s.id]: pub }))} className="h-10 px-2 text-ink-2 underline">
                      변경 취소
                    </button>
                  )}
                </div>
              </aside>
            );
          })()}
      </div>

      {/* system bar */}
      <footer className="tnum flex h-7 shrink-0 items-center gap-4 border-t border-line bg-white px-4 text-[11px] text-ink-2">
        <span>{ops.mode === "shared" ? "상태 공유: 서버" : ops.mode === "demo" ? "상태 공유: 이 브라우저" : "연결 중"}</span>
        {!ops.authRequired && <span className="rounded bg-canvas px-1.5 py-0.5 font-semibold text-ink-2">데모</span>}
        {mock && <span className="rounded bg-canvas px-1.5 py-0.5 font-semibold text-ink-2">샘플 데이터</span>}
        <span>수신 {hb.applied}/{hb.total}</span>
        <span>마지막 갱신 {ops.state.updated_at ? fmtTime(ops.state.updated_at, "ko") : "–"}</span>
        {log.length > 0 && <span>비상 {log.map((e) => `${e.on ? "켜짐" : "해제"} ${fmtTime(e.at, "ko")}`).join(" · ")}</span>}
        {staleLive && <span className="font-semibold text-[#B45309]">실시간 값 지연</span>}
        <span className="ml-auto">1–4 탭 전환</span>
      </footer>

      {/* first-run tour */}
      {tour !== null && (
        <div role="dialog" aria-label="안내" className="fixed bottom-10 right-6 z-30 w-72 rounded-xl border border-line bg-white p-4 shadow-lg">
          <p className="text-[12px] text-ink-2">{tour + 1}/3</p>
          <p className="mt-1 text-sm font-bold">{["① 상황판에서 예보 확인", "② 송출 화면을 눌러 출구 지정·승인", "③ 비상 시 오른쪽 위 빨간 버튼"][tour]}</p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={closeTour} className="h-8 px-2 text-ink-2">
              닫기
            </button>
            <button type="button" onClick={() => (tour < 2 ? setTour(tour + 1) : closeTour())} className="h-8 rounded-md bg-brand px-3 font-semibold text-white">
              {tour < 2 ? "다음" : "완료"}
            </button>
          </div>
        </div>
      )}

      {/* emergency dialogs */}
      <dialog ref={onDialog} aria-labelledby="em-on" className="m-auto max-w-md rounded-xl border border-line p-0 backdrop:bg-black/40">
        <div className="p-5">
          <h2 id="em-on" className="text-lg font-bold text-danger">
            비상 모드로 전환할까요?
          </h2>
          <p className="mt-2 text-sm">모든 사이니지와 모바일 안내가 &apos;안내 요원의 지시에 따라 주세요&apos; 화면으로 즉시 전환됩니다.</p>
          <p className="mt-1 text-[12px] text-ink-2">OLFLOW는 대피 안내 시스템이 아닙니다. 현장 매뉴얼을 따르세요.</p>
          {ops.authRequired && (
            <input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="운영자 코드" aria-label="운영자 코드" className="mt-3 h-9 rounded border border-line px-2" autoComplete="off" />
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => onDialog.current?.close()} className="h-10 rounded-md border border-line px-4 font-semibold">
              취소
            </button>
            <button
              type="button"
              onClick={async () => {
                onDialog.current?.close();
                await setEmergency(true);
              }}
              className="h-10 rounded-md bg-danger px-4 font-bold text-white"
            >
              전환
            </button>
          </div>
        </div>
      </dialog>
      <dialog ref={offDialog} aria-labelledby="em-off" className="m-auto max-w-md rounded-xl border border-line p-0 backdrop:bg-black/40">
        <div className="p-5">
          <h2 id="em-off" className="text-lg font-bold">
            비상 모드를 해제할까요?
          </h2>
          <p className="mt-2 text-sm">해제하면 모든 화면이 출차 안내로 돌아갑니다. 현장 책임자 확인 후 해제하세요.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => offDialog.current?.close()} className="h-10 rounded-md bg-brand px-4 font-bold text-white">
              비상 모드 유지
            </button>
            <button
              type="button"
              onClick={async () => {
                offDialog.current?.close();
                await setEmergency(false);
              }}
              className="h-10 rounded-md border border-line px-4 font-semibold"
            >
              확인했고 해제합니다
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

function ReportMetrics() {
  const [m, setM] = useState<unknown | null>(null);
  useEffect(() => {
    getJson<unknown>("/data/metrics.json").then((j) => setM(j && typeof j === "object" ? j : null));
  }, []);
  return <MetricsView metrics={m} />;
}
