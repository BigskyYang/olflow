// Per-route in-memory TTL cache for the live proxies.
// Lives for the serverless instance lifetime; the CDN cache (s-maxage) is the
// main shared cache on Vercel. On upstream failure the last good value is
// returned with stale=true; with no good value, {ok:false}.

type Entry<T> = { value: T; at: number };
const store = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

export interface Cached<T> {
  value: T | null;
  stale: boolean;
  error?: string;
}

export async function cachedFetch<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
): Promise<Cached<T>> {
  const now = Date.now();
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && now - hit.at < ttlMs) return { value: hit.value, stale: false };

  let p = inflight.get(key) as Promise<T> | undefined;
  if (!p) {
    p = loader();
    inflight.set(key, p);
  }
  try {
    const value = await p;
    store.set(key, { value, at: Date.now() });
    return { value, stale: false };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "upstream_error";
    if (hit) return { value: hit.value, stale: true, error: msg };
    return { value: null, stale: false, error: msg };
  } finally {
    inflight.delete(key);
  }
}

export function cacheHeaders(ttlSec: number, ok: boolean): HeadersInit {
  return {
    "Cache-Control": ok
      ? `public, max-age=0, s-maxage=${ttlSec}, stale-while-revalidate=${ttlSec}`
      : "public, max-age=0, s-maxage=15",
  };
}

export class UpstreamError extends Error {}

/** fetch with timeout; never includes the URL (which may hold a key) in errors */
export async function fetchUpstream(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const name = e instanceof Error ? e.name : "Error";
    throw new UpstreamError(name === "TimeoutError" ? "upstream_timeout" : "upstream_unreachable");
  }
  if (!res.ok) throw new UpstreamError(`upstream_http_${res.status}`);
  return res;
}

export function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}
