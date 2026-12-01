// Shared OLFLOW display/decision logic. Numbers come from forecast JSON or
// data/ops_config.json (display rules) — nothing is invented here.
import cfg from "@/data/ops_config.json";
import mapPoints from "@/data/map_points.json";
import screensJson from "@/data/screens.json";
import type {
  Arrow,
  EventIndexItem,
  Forecast,
  GateForecast,
  GateId,
  OpsLogEntry,
  OpsState,
  RecommendChoice,
  SceneConfig,
  SceneId,
  ScreenDef,
  ScreenSetting,
} from "./types";

export const OPS_CONFIG = cfg;
export const SCREENS = screensJson as ScreenDef[];
export const screenById = (id: string | null | undefined) => SCREENS.find((s) => s.id === id) ?? null;

/** Only these gates are recommendation candidates (2025 data: cars cross between them). */
export const GATE_ORDER: GateId[] = ["E2", "N2", "S2"];

const GATES = mapPoints.gates as { id: GateId; name: string; name_en: string }[];

export function gateName(id: GateId, lang: "ko" | "en" = "ko"): string {
  const g = GATES.find((x) => x.id === id);
  return g ? (lang === "en" ? g.name_en : g.name) : id;
}

export function gateIdOf(gateLabel: string): GateId | null {
  const g = GATES.find((x) => gateLabel.replace(/\s/g, "").startsWith(x.name));
  return g ? g.id : null;
}

export interface CandidateGate {
  id: GateId;
  gate: GateForecast;
}

/** The candidate gates present in a forecast, in display order. */
export function candidateGates(fc: Forecast): CandidateGate[] {
  const out: CandidateGate[] = [];
  for (const id of GATE_ORDER) {
    const g = fc.gates.find((x) => gateIdOf(x.gate) === id);
    if (g) out.push({ id, gate: g });
  }
  return out;
}

// ---- status ----

export type Status = "light" | "moderate" | "busy";
/** Dark surfaces (signage). */
export const STATUS_COLOR: Record<Status, string> = { light: "#1DB954", moderate: "#FF8A00", busy: "#FF3B30" };
/** Light surfaces (Ops, mobile): higher contrast on white. */
export const STATUS_COLOR_LIGHT: Record<Status, string> = { light: "#15803D", moderate: "#B45309", busy: "#B91C1C" };
export const STATUS_WORD: Record<Status, { ko: string; en: string }> = {
  light: { ko: "여유", en: "Light" },
  moderate: { ko: "보통", en: "Moderate" },
  busy: { ko: "붐빔", en: "Busy" },
};

export function statusOf(maxWaitMin: number): Status {
  const t = cfg.status_thresholds_min;
  if (maxWaitMin <= t.light_max) return "light";
  if (maxWaitMin <= t.moderate_max) return "moderate";
  return "busy";
}

// ---- time / offsets ----

export function minutesSinceEnd(schedEndIso: string, now: Date): number {
  return (now.getTime() - new Date(schedEndIso).getTime()) / 60_000;
}

export function offsetsOf(fc: Forecast): number[] {
  return [...new Set(fc.gates.flatMap((g) => g.depart_options.map((o) => o.depart_offset_min)))].sort((a, b) => a - b);
}

/** Forecast offset that applies "now": the largest offset ≤ elapsed (before the end → first offset). */
export function currentOffset(fc: Forecast, now: Date): number | null {
  const offs = offsetsOf(fc);
  if (!offs.length) return null;
  const el = minutesSinceEnd(fc.sched_end_ts, now);
  let cur = offs[0];
  for (const o of offs) if (o <= el) cur = o;
  return cur;
}

export function optionAt(g: GateForecast, offset: number) {
  return g.depart_options.find((o) => o.depart_offset_min === offset) ?? null;
}

/**
 * Interval for a gate's max wait at `offset`, derived from the forecast band:
 * the remaining-cars total scales with Σlo/Σpred and Σhi/Σpred over bins ≥ offset.
 */
export function waitInterval(fc: Forecast, g: GateForecast, offset: number): [number, number] | null {
  const o = optionAt(g, offset);
  if (!o) return null;
  const bins = fc.bins.filter((b) => b.t_min >= offset);
  const sp = bins.reduce((a, b) => a + b.pred, 0);
  if (!bins.length || sp <= 0 || bins.some((b) => typeof b.lo !== "number" || typeof b.hi !== "number")) return null;
  const lo = bins.reduce((a, b) => a + b.lo, 0) / sp;
  const hi = bins.reduce((a, b) => a + b.hi, 0) / sp;
  return [o.max_wait_min * lo, o.max_wait_min * hi];
}

/** % reduction of max wait if leaving 30 min later, from depart_options only. */
export function reductionPct(g: GateForecast, offset: number): number | null {
  const a = optionAt(g, offset);
  const b = optionAt(g, offset + 30);
  if (!a || !b || a.max_wait_min <= 0) return null;
  const pct = Math.round((1 - b.max_wait_min / a.max_wait_min) * 100);
  return pct > 0 ? pct : null;
}

/** Reduction across all candidate gates (sum of max waits). */
export function overallReductionPct(gates: CandidateGate[], offset: number): number | null {
  let a = 0;
  let b = 0;
  for (const g of gates) {
    const x = optionAt(g.gate, offset);
    const y = optionAt(g.gate, offset + 30);
    if (!x || !y) return null;
    a += x.max_wait_min;
    b += y.max_wait_min;
  }
  if (a <= 0) return null;
  const pct = Math.round((1 - b / a) * 100);
  return pct > 0 ? pct : null;
}

// ---- recommendation (P0-1 / P0-3) ----

export type Decision =
  | { kind: "gate"; gate: GateId; why: "priority" | "clearly_better" | "manual"; isMin: boolean }
  | { kind: "none"; why: "similar" | "busy" | "off" | "clear" };

/** Is gate a clearly better than gate b? (gap ≥ threshold AND intervals separated when available) */
export function clearlyBetter(fc: Forecast, a: CandidateGate, b: CandidateGate, offset: number): boolean {
  const wa = optionAt(a.gate, offset)?.max_wait_min;
  const wb = optionAt(b.gate, offset)?.max_wait_min;
  if (wa == null || wb == null) return false;
  if (wb - wa < cfg.recommend.min_gap_min) return false;
  if (!cfg.recommend.require_interval_separation) return true;
  const ia = waitInterval(fc, a.gate, offset);
  const ib = waitInterval(fc, b.gate, offset);
  if (!ia || !ib) return true; // no interval → gap only
  return ia[1] < ib[0];
}

/**
 * Decide what a screen (or the mobile view) recommends.
 * - auto: the screen's 1st-priority gate, switched only when another is clearly better;
 *   no gate at all when every candidate is within the gap threshold.
 * - a busy recommended gate turns gate recommendation off (time shift first).
 */
export function decide(
  fc: Forecast,
  offset: number,
  choice: RecommendChoice,
  priority: GateId[] | null,
): Decision {
  const gates = candidateGates(fc).filter((g) => optionAt(g.gate, offset));
  if (choice === "off" || !gates.length) return { kind: "none", why: "off" };
  const wait = (g: CandidateGate) => optionAt(g.gate, offset)!.max_wait_min;
  const minWait = Math.min(...gates.map(wait));
  const finish = (g: CandidateGate, why: "priority" | "clearly_better" | "manual"): Decision =>
    statusOf(wait(g)) === "busy" ? { kind: "none", why: "busy" } : { kind: "gate", gate: g.id, why, isMin: wait(g) === minWait };

  if (choice !== "auto") {
    const g = gates.find((x) => x.id === choice);
    return g ? finish(g, "manual") : { kind: "none", why: "off" };
  }
  // Everything already light: no need to steer — "leaving now is fine".
  if (gates.every((g) => statusOf(wait(g)) === "light")) return { kind: "none", why: "clear" };

  const spread = Math.max(...gates.map(wait)) - minWait;
  if (spread < cfg.recommend.min_gap_min) {
    // All similar: if they are all busy say so, else time shift only.
    return gates.every((g) => statusOf(wait(g)) === "busy") ? { kind: "none", why: "busy" } : { kind: "none", why: "similar" };
  }
  const order = (priority?.length ? priority : [...gates].sort((a, b) => wait(a) - wait(b)).map((g) => g.id)).filter((id) =>
    gates.some((g) => g.id === id),
  );
  const primary = gates.find((g) => g.id === order[0]) ?? gates[0];
  const better = gates.filter((g) => g.id !== primary.id && clearlyBetter(fc, g, primary, offset)).sort((a, b) => wait(a) - wait(b));
  return better.length ? finish(better[0], "clearly_better") : finish(primary, "priority");
}

export function arrowFor(screen: ScreenDef | null, gate: GateId): Arrow {
  return screen?.arrows?.[gate] ?? "none";
}

/** Nearest upcoming or in-progress event (in progress = until end + configured window). */
export function pickEvent(events: EventIndexItem[], now: Date): EventIndexItem | null {
  const win = cfg.event_active_after_end_min;
  const live = events
    .filter((e) => minutesSinceEnd(e.sched_end_ts, now) <= win)
    .sort((a, b) => a.sched_end_ts.localeCompare(b.sched_end_ts));
  return live[0] ?? null;
}

// ---- ops state ----

export function defaultOpsState(): OpsState {
  const screens: Record<string, ScreenSetting> = {};
  for (const s of SCREENS) screens[s.id] = { recommend: "auto", event_id: null, approved_at: null, previous: null, scenes: defaultScenes() };
  return { emergency: false, emergency_since: null, emergency_log: [], screens, updated_at: null };
}

const GATE_SET = new Set<string>(GATE_ORDER);
const ID_RE = /^[0-9]{8}-[0-9]{4}-[A-Z0-9_]+$/;
const str = (v: unknown, n = 40) => (typeof v === "string" ? v.slice(0, n) : null);
const choiceOf = (v: unknown): RecommendChoice => (v === "auto" || v === "off" || GATE_SET.has(String(v)) ? (v as RecommendChoice) : "auto");
const eventOf = (v: unknown) => (typeof v === "string" && ID_RE.test(v) ? v : null);

export const SCENE_IDS: SceneId[] = ["gates", "flow", "wait"];

export function defaultScenes(): SceneConfig {
  const d = cfg.scenes;
  return { order: [...(d.order as SceneId[])], durations: { ...(d.durations as Record<SceneId, number>) }, english: d.english };
}

export function sanitizeScenes(v: unknown): SceneConfig {
  const base = defaultScenes();
  if (!v || typeof v !== "object") return base;
  const o = v as Record<string, unknown>;
  const order = Array.isArray(o.order) ? [...new Set(o.order.filter((x): x is SceneId => SCENE_IDS.includes(x as SceneId)))] : base.order;
  const durations = { ...base.durations };
  if (o.durations && typeof o.durations === "object") {
    for (const id of SCENE_IDS) {
      const n = Number((o.durations as Record<string, unknown>)[id]);
      if (Number.isFinite(n)) durations[id] = Math.min(60, Math.max(3, Math.round(n)));
    }
  }
  return { order: order.length ? order : base.order, durations, english: o.english !== false };
}

/** Validate/sanitise an untrusted ops state object; unknown fields dropped. */
export function sanitizeOpsState(input: unknown): OpsState | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  const base = defaultOpsState();
  const screensIn = (o.screens && typeof o.screens === "object" ? o.screens : {}) as Record<string, unknown>;
  for (const id of Object.keys(base.screens)) {
    const s = screensIn[id] as Record<string, unknown> | undefined;
    if (!s) continue;
    const p = s.previous as Record<string, unknown> | null | undefined;
    base.screens[id] = {
      recommend: choiceOf(s.recommend),
      event_id: eventOf(s.event_id),
      approved_at: str(s.approved_at),
      scenes: sanitizeScenes(s.scenes),
      previous:
        p && typeof p === "object"
          ? { recommend: choiceOf(p.recommend), event_id: eventOf(p.event_id), approved_at: str(p.approved_at), scenes: sanitizeScenes(p.scenes) }
          : null,
    };
  }
  base.emergency = o.emergency === true;
  base.emergency_since = base.emergency ? str(o.emergency_since) : null;
  base.emergency_log = (Array.isArray(o.emergency_log) ? o.emergency_log : [])
    .filter((e): e is Record<string, unknown> => !!e && typeof e === "object")
    .map((e) => ({ on: e.on === true, at: str(e.at) ?? "" }) as OpsLogEntry)
    .filter((e) => e.at)
    .slice(-10);
  base.updated_at = str(o.updated_at);
  return base;
}

// ---- flow (signage scene 2) ----

/**
 * Max wait if leaving at minute t (relative to sched end), using the contract's
 * definition (cars still to exit × gate share ÷ gate saturation rate), taking the
 * worst candidate gate. Built from forecast bins only.
 */
export function flowWaitAt(fc: Forecast, t: number): number | null {
  const gates = candidateGates(fc);
  if (!gates.length) return null;
  // Same definition as the export: show cars only (pred − bg when bg is given).
  const remaining = fc.bins.filter((b) => b.t_min >= t).reduce((a, b) => a + Math.max(0, b.pred - (b.bg ?? 0)), 0);
  let worst = 0;
  for (const g of gates) if (g.gate.sat_rate_per_min > 0) worst = Math.max(worst, (remaining * g.gate.share) / g.gate.sat_rate_per_min);
  return worst;
}

export interface FlowPoint {
  t: number;
  pred: number;
  status: Status;
}

export function flowSeries(fc: Forecast): FlowPoint[] {
  const { from_min, to_min } = cfg.flow;
  return fc.bins
    .filter((b) => b.t_min >= from_min && b.t_min <= to_min)
    .map((b) => ({ t: b.t_min, pred: b.pred, status: statusOf(flowWaitAt(fc, b.t_min) ?? 0) }));
}

/** Earliest departure time ≥ max(now, 0) that is "light" (else "moderate"); null if none. */
export function recommendedDeparture(series: FlowPoint[], nowT: number): number | null {
  const from = Math.max(0, nowT);
  const after = series.filter((p) => p.t >= from - 14);
  return after.find((p) => p.status === "light")?.t ?? after.find((p) => p.status === "moderate")?.t ?? null;
}

// ---- event phase ----

export type Phase = "before" | "during" | "exiting" | "after";

/** event_id = YYYYMMDD-HHMM-VENUE → scheduled start (KST). */
export function startOf(eventId: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})-/.exec(eventId);
  return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`) : null;
}

export function phaseOf(eventId: string, schedEndIso: string, now: Date): { phase: Phase; sinceEnd: number } {
  const start = startOf(eventId);
  const sinceEnd = Math.round(minutesSinceEnd(schedEndIso, now));
  if (start && now < start) return { phase: "before", sinceEnd };
  if (sinceEnd < 0) return { phase: "during", sinceEnd };
  if (sinceEnd <= cfg.event_active_after_end_min) return { phase: "exiting", sinceEnd };
  return { phase: "after", sinceEnd };
}

// ---- honesty / windows / places ----

export function isMock(fc: { mock?: boolean; model?: { version?: string }; title?: string } | null | undefined): boolean {
  if (!fc) return false;
  if (typeof fc.mock === "boolean") return fc.mock;
  return Boolean(fc.model?.version?.startsWith("mock") || fc.title?.startsWith("[목업]"));
}

/** Signage guidance window: start − before_start_min … end + after_end_min. */
export function inShowWindow(eventId: string, schedEndIso: string, now: Date): boolean {
  const w = cfg.show_window;
  const start = startOf(eventId) ?? new Date(new Date(schedEndIso).getTime() - 150 * 60_000);
  const t = now.getTime();
  return t >= start.getTime() - w.before_start_min * 60_000 && t <= new Date(schedEndIso).getTime() + w.after_end_min * 60_000;
}

/** KST hour (0–23) of a date. */
export function kstHour(d: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", hour12: false }).format(d)) % 24;
}

/** Can the place be visited at `now` (FAQ hours, lawn season)? */
export function spotOpen(spot: { area?: string; open_season: { from: string; to: string } | null }, now: Date, dateIso: string, inSeasonFn: (d: string, s: { from: string; to: string } | null) => boolean): boolean {
  const h = kstHour(now);
  const ph = cfg.park_hours;
  if (h < ph.open) return false;
  if ((spot.area ?? "inner") === "inner" && h >= ph.inner_close) return false;
  return inSeasonFn(dateIso, spot.open_season);
}

export function inBloom(now: Date): boolean {
  const m = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", month: "numeric" }).format(now));
  return (cfg.rose_bloom_months as number[]).includes(m);
}
