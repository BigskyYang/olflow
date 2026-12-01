// Public site address for QR codes. NEXT_PUBLIC_SITE_URL (e.g. https://olflow.example)
// is shown as a short address; on localhost or when unset, only the QR is shown.
export function siteOrigin(): string {
  const env = process.env.NEXT_PUBLIC_SITE_URL;
  if (env && /^https?:\/\//.test(env)) return env.replace(/\/+$/, "");
  return typeof window === "undefined" ? "" : window.location.origin;
}

export function siteShort(path = "/m"): string | null {
  const env = process.env.NEXT_PUBLIC_SITE_URL;
  if (!env) return null;
  try {
    const u = new URL(env);
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) return null;
    return `${u.host}${path}`;
  } catch {
    return null;
  }
}

/** Representative out-of-sample show used by hub links (guidance visible at +15 min). */
export const DEMO_QS = "event=20250711-1930-KSPO_DOME&at=15";
