// Data contract shared with the analysis pipeline (analysis/exit_model.py --export).
// Real pipeline output overwrites web/public/data/** with the same schema.

export type Split = "train" | "test" | "future";

export type VenueCode =
  | "KSPO_DOME"
  | "TICKETLINK_ARENA"
  | "OLYMPIC_HALL"
  | "WOORI_ART_HALL"
  | "MUSE_LIVE"
  | "OUTDOOR_88"
  | "OUTDOOR_LAKE"
  | "OTHER";

/** One row of web/public/data/events_index.json */
export interface EventIndexItem {
  mock?: boolean;
  /** mock-only: default scenario for /demo */
  demo?: boolean;
  event_id: string; // YYYYMMDD-HHMM-{venue_code}
  title: string;
  title_en: string | null;
  date: string; // YYYY-MM-DD
  venue_code: VenueCode;
  sched_end_ts: string; // ISO 8601 with +09:00
  split: Split;
  concurrent_warning: boolean;
}

/** 15-minute bin relative to sched_end_ts (t=0). */
export interface ForecastBin {
  t_min: number;
  /** general (non-show) park traffic in this bin; remaining show cars use pred - bg */
  bg?: number | null;
  pred: number;
  lo: number; // 10% residual quantile (train only)
  hi: number; // 90% residual quantile (train only)
  actual?: number | null; // past events only
}

export interface DepartOption {
  depart_offset_min: number; // 0, 30, 60 ...
  remaining_cars: number; // show cars still to exit via this gate
  max_wait_min: number; // remaining_cars / sat_rate_per_min (upper bound)
}

export interface GateForecast {
  gate: string; // e.g. "동2문출구"
  share: number; // 0..1
  sat_rate_per_min: number;
  depart_options: DepartOption[];
}

/** web/public/data/forecast/{event_id}.json */
export interface Forecast {
  /** true = generated mock data (never shown as real results) */
  mock?: boolean;
  event_id: string;
  title: string;
  title_en: string | null;
  venue_code: VenueCode;
  sched_end_ts: string;
  out_of_sample: boolean;
  audience_used: number;
  audience_source: "actual" | "proxy" | string;
  concurrent_warning: boolean;
  bins: ForecastBin[];
  gates: GateForecast[];
  observed_clear_min_median: number | null;
  model: { name: string; version: string };
  sources: string[];
}

/** web/data/park_spots.json */
export interface ParkSpot {
  id: string;
  name: string;
  name_en: string;
  desc: string;
  desc_en: string;
  walk_min_from_venue: number | null;
  open_note: string;
  open_note_en: string;
  /** "MM-DD" inclusive range when lawn access is allowed; null = all year */
  open_season: { from: string; to: string } | null;
  lat: number;
  lng: number;
  approx: boolean;
  source: string;
  /** plaza = 평화의광장·만남의광장 (open until 24h); inner = rest of the park (until 22h) */
  area?: "inner" | "plaza";
}

/** web/data/faq.json */
export interface FaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
  registered: string;
}

// ---- Live API responses (shape returned by our own /api/live/* routes) ----

export interface LiveFail {
  ok: false;
  error: string;
}

export interface LiveParkingOk {
  ok: true;
  parking_sum: number;
  fetched_at: string;
  stale?: boolean;
}

export interface CityForecastPoint {
  time: string;
  level: string;
  min: number | null;
  max: number | null;
}

export interface LiveCityOk {
  ok: true;
  area_name: string;
  area_code: string;
  congestion_level: string;
  congestion_message: string;
  population_min: number | null;
  population_max: number | null;
  population_time: string | null;
  forecast: CityForecastPoint[];
  fetched_at: string;
  stale?: boolean;
}

export interface LiveWeatherOk {
  ok: true;
  base_date: string;
  base_time: string;
  temp_c: number | null;
  rain_1h_mm: number | null;
  humidity_pct: number | null;
  wind_ms: number | null;
  precip_type: number | null; // PTY code
  fetched_at: string;
  stale?: boolean;
}

export type LiveParking = LiveParkingOk | LiveFail;
export type LiveCity = LiveCityOk | LiveFail;
export type LiveWeather = LiveWeatherOk | LiveFail;

// ---- Concierge ----

export interface ChatSource {
  id: string;
  kind: "faq" | "event" | "forecast";
  title: string;
  snippet: string;
  source: string;
  href?: string;
  score: number;
}

export interface ChatResponse {
  ok: boolean;
  mode: "llm" | "faq";
  lang: "ko" | "en";
  answer: string | null;
  sources: ChatSource[];
  notice?: "no_llm_key" | "daily_cap" | "llm_error" | "no_match";
  cached?: boolean;
}

// ---- OLFLOW ops (signage / admin shared state) ----

export type GateId = "E2" | "N2" | "S2";
export type Arrow = "up" | "left" | "right" | "none";

export interface ScreenDef {
  id: string;
  name: string;
  name_en: string;
  location: string;
  /** pedestrian = car pictogram, no arrows; vehicle = arrows from `arrows` */
  space: "pedestrian" | "vehicle";
  /** adjacent gates in priority order (1st = default for this screen) */
  gate_priority: GateId[];
  /** arrow per (screen, gate) */
  arrows: Record<GateId, Arrow>;
  lat: number;
  lng: number;
  approx: boolean;
}

/** Operator choice: auto (screen-based distribution), a fixed gate, or no gate (time shift only). */
export type RecommendChoice = "auto" | "off" | GateId;

export type SceneId = "gates" | "flow" | "wait";

export interface SceneConfig {
  order: SceneId[];
  durations: Record<SceneId, number>;
  english: boolean;
}

export interface ScreenSetting {
  recommend: RecommendChoice;
  /** scene rotation for this screen (defaults from ops_config.json) */
  scenes?: SceneConfig;
  /** event this screen broadcasts; null = nearest upcoming/in-progress */
  event_id: string | null;
  approved_at: string | null;
  previous?: { recommend: RecommendChoice; event_id: string | null; approved_at: string | null; scenes?: SceneConfig } | null;
}

export interface OpsLogEntry {
  on: boolean;
  at: string;
}

export interface OpsState {
  emergency: boolean;
  emergency_since: string | null;
  emergency_log: OpsLogEntry[];
  screens: Record<string, ScreenSetting>;
  updated_at: string | null;
}

export interface Heartbeat {
  at: string;
  /** updated_at of the ops state this screen last applied */
  seen: string | null;
  emergency: boolean;
}

/** Exit status word (defined in lib/olflow). */
export type { Status } from "./olflow";
