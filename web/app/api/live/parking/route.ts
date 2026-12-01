import { connection } from "next/server";
import { cacheHeaders, cachedFetch, fetchUpstream, toNum, UpstreamError } from "@/lib/liveCache";
import type { LiveParking } from "@/lib/types";

// Agency-published public key (not a secret): ksponco.or.kr real-time parking.
const URL = "https://www.ksponco.or.kr/online/main/parkingorsApi.do?apiKey=PARKING21803504";
const TTL_SEC = 60;

async function load() {
  const res = await fetchUpstream(URL);
  let body: unknown;
  try {
    body = JSON.parse(await res.text());
  } catch {
    throw new UpstreamError("upstream_bad_json");
  }
  const n = Array.isArray(body) ? toNum((body[0] as { parking_sum?: unknown })?.parking_sum) : null;
  if (n === null) throw new UpstreamError("upstream_bad_shape");
  return { parking_sum: n, fetched_at: new Date().toISOString() };
}

export async function GET() {
  await connection();
  const r = await cachedFetch("parking", TTL_SEC * 1000, load);
  const body: LiveParking = r.value
    ? { ok: true, ...r.value, ...(r.stale ? { stale: true } : {}) }
    : { ok: false, error: r.error ?? "unavailable" };
  return Response.json(body, { headers: cacheHeaders(TTL_SEC, body.ok && !r.stale) });
}
