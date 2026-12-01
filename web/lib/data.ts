// Server-only loaders for the static forecast JSON (web/public/data/**).
// Everything shown in the UI comes from these files; nothing is hard-coded.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";
import type { EventIndexItem, Forecast } from "./types";

const DATA_DIR = path.join(process.cwd(), "public", "data");
const ID_RE = /^[0-9]{8}-[0-9]{4}-[A-Z0-9_]+$/;

export async function getEventsIndex(): Promise<EventIndexItem[]> {
  "use cache";
  cacheLife("max");
  try {
    const raw = await readFile(path.join(DATA_DIR, "events_index.json"), "utf8");
    const arr = JSON.parse(raw) as EventIndexItem[];
    return [...arr].sort((a, b) => a.sched_end_ts.localeCompare(b.sched_end_ts));
  } catch {
    return [];
  }
}

export async function getForecast(eventId: string): Promise<Forecast | null> {
  "use cache";
  cacheLife("max");
  if (!ID_RE.test(eventId)) return null;
  try {
    const raw = await readFile(path.join(DATA_DIR, "forecast", `${eventId}.json`), "utf8");
    return JSON.parse(raw) as Forecast;
  } catch {
    return null;
  }
}

/** Non-cached variant for the chat route (reads all forecasts for retrieval). */
export async function readAllForecasts(ids: string[]): Promise<Forecast[]> {
  const out: Forecast[] = [];
  for (const id of ids) {
    if (!ID_RE.test(id)) continue;
    try {
      const raw = await readFile(path.join(DATA_DIR, "forecast", `${id}.json`), "utf8");
      out.push(JSON.parse(raw) as Forecast);
    } catch {
      /* missing forecast file: skip */
    }
  }
  return out;
}

export async function readEventsIndexUncached(): Promise<EventIndexItem[]> {
  try {
    return JSON.parse(await readFile(path.join(DATA_DIR, "events_index.json"), "utf8")) as EventIndexItem[];
  } catch {
    return [];
  }
}

/** Optional analysis output (public/data/metrics.json). null = not produced yet. */
export async function getMetrics(): Promise<unknown | null> {
  "use cache";
  cacheLife("max");
  try {
    return JSON.parse(await readFile(path.join(DATA_DIR, "metrics.json"), "utf8")) as unknown;
  } catch {
    return null;
  }
}
