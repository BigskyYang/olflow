import { connection } from "next/server";
import { cacheHeaders, cachedFetch, fetchUpstream, toNum, UpstreamError } from "@/lib/liveCache";
import type { LiveWeather } from "@/lib/types";

// KMA ultra-short-term observation (초단기실황), grid nx=62 ny=126 (Songpa-gu).
const ENDPOINT = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst";
const NX = 62;
const NY = 126;
const TTL_SEC = 3600;

/** Latest full hour (KST) that is at least 40 minutes old. */
function baseDateTime(now = new Date()) {
  const kst = new Date(now.getTime() - 40 * 60_000 + 9 * 3600_000);
  const base_date = kst.toISOString().slice(0, 10).replace(/-/g, "");
  const base_time = `${String(kst.getUTCHours()).padStart(2, "0")}00`;
  return { base_date, base_time };
}

async function load(base_date: string, base_time: string) {
  const key = process.env.DATA_GO_KR_SERVICE_KEY;
  if (!key) throw new UpstreamError("missing_key");
  // Accept either the "encoding" (already %-escaped) or "decoding" key form.
  const sk = key.includes("%") ? key : encodeURIComponent(key);
  const url =
    `${ENDPOINT}?serviceKey=${sk}&pageNo=1&numOfRows=20&dataType=JSON` +
    `&base_date=${base_date}&base_time=${base_time}&nx=${NX}&ny=${NY}`;
  const res = await fetchUpstream(url, {}, 8000);
  let j: { response?: { header?: { resultCode?: string }; body?: { items?: { item?: { category: string; obsrValue: string }[] } } } };
  try {
    j = JSON.parse(await res.text());
  } catch {
    throw new UpstreamError("upstream_bad_json"); // e.g. XML error for an invalid key
  }
  const code = j.response?.header?.resultCode;
  if (code !== "00") throw new UpstreamError(`upstream_result_${code ?? "unknown"}`);
  const items = j.response?.body?.items?.item ?? [];
  const get = (c: string) => toNum(items.find((i) => i.category === c)?.obsrValue);
  return {
    base_date,
    base_time,
    temp_c: get("T1H"),
    rain_1h_mm: get("RN1"),
    humidity_pct: get("REH"),
    wind_ms: get("WSD"),
    precip_type: get("PTY"),
    fetched_at: new Date().toISOString(),
  };
}

export async function GET() {
  await connection();
  const { base_date, base_time } = baseDateTime();
  // Keyed by base time so a new observation hour is fetched as soon as it exists.
  const r = await cachedFetch(`weather:${base_date}${base_time}`, TTL_SEC * 1000, () => load(base_date, base_time));
  const body: LiveWeather = r.value
    ? { ok: true, ...r.value, ...(r.stale ? { stale: true } : {}) }
    : { ok: false, error: r.error ?? "unavailable" };
  // CDN TTL capped so a fresh hourly base_time is picked up within ~10 min.
  return Response.json(body, { headers: cacheHeaders(body.ok ? 600 : 15, body.ok && !r.stale) });
}
