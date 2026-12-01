import { connection } from "next/server";
import { cacheHeaders, cachedFetch, fetchUpstream, toNum, UpstreamError } from "@/lib/liveCache";
import type { CityForecastPoint, LiveCity } from "@/lib/types";

// Seoul real-time city data, area 올림픽공원 (POI127). HTTP only -> server-side.
const AREA = "올림픽공원";
const TTL_SEC = 300;

interface RawLive {
  AREA_NM?: string;
  AREA_CD?: string;
  AREA_CONGEST_LVL?: string;
  AREA_CONGEST_MSG?: string;
  AREA_PPLTN_MIN?: string;
  AREA_PPLTN_MAX?: string;
  PPLTN_TIME?: string;
  FCST_YN?: string;
  FCST_PPLTN?: { FCST_TIME?: string; FCST_CONGEST_LVL?: string; FCST_PPLTN_MIN?: string; FCST_PPLTN_MAX?: string }[];
}

async function load() {
  const key = process.env.SEOUL_OPEN_API_KEY;
  if (!key) throw new UpstreamError("missing_key");
  const url = `http://openapi.seoul.go.kr:8088/${encodeURIComponent(key)}/json/citydata/1/5/${encodeURIComponent(AREA)}`;
  const res = await fetchUpstream(url, {}, 10000);
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(await res.text());
  } catch {
    throw new UpstreamError("upstream_bad_json");
  }
  const result = (j.RESULT ?? {}) as Record<string, string>;
  const code = result["RESULT.CODE"] ?? result.CODE;
  if (code && code !== "INFO-000") throw new UpstreamError(`upstream_result_${code}`);
  const city = j.CITYDATA as { AREA_NM?: string; AREA_CD?: string; LIVE_PPLTN_STTS?: RawLive[] } | undefined;
  const live = city?.LIVE_PPLTN_STTS?.[0];
  if (!live || !live.AREA_CONGEST_LVL) throw new UpstreamError("upstream_bad_shape");
  const forecast: CityForecastPoint[] = (live.FCST_YN === "Y" ? (live.FCST_PPLTN ?? []) : []).map((f) => ({
    time: f.FCST_TIME ?? "",
    level: f.FCST_CONGEST_LVL ?? "",
    min: toNum(f.FCST_PPLTN_MIN),
    max: toNum(f.FCST_PPLTN_MAX),
  }));
  return {
    area_name: live.AREA_NM ?? city?.AREA_NM ?? AREA,
    area_code: live.AREA_CD ?? city?.AREA_CD ?? "POI127",
    congestion_level: live.AREA_CONGEST_LVL,
    congestion_message: live.AREA_CONGEST_MSG ?? "",
    population_min: toNum(live.AREA_PPLTN_MIN),
    population_max: toNum(live.AREA_PPLTN_MAX),
    population_time: live.PPLTN_TIME ?? null,
    forecast,
    fetched_at: new Date().toISOString(),
  };
}

export async function GET() {
  await connection();
  const r = await cachedFetch("citydata", TTL_SEC * 1000, load);
  const body: LiveCity = r.value
    ? { ok: true, ...r.value, ...(r.stale ? { stale: true } : {}) }
    : { ok: false, error: r.error ?? "unavailable" };
  return Response.json(body, { headers: cacheHeaders(TTL_SEC, body.ok && !r.stale) });
}
