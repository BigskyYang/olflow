"use client";

import { useEffect, useState } from "react";

// `?at=<minutes>` = virtual "now" relative to the shown event's scheduled end.
// /demo also pushes updates with postMessage({type:"olflow-at", at}) and pages
// forward them to their own iframes (Ops thumbnails) so everything stays in sync.
export const AT_MSG = "olflow-at";

function readAt(): number | null {
  try {
    const v = new URLSearchParams(window.location.search).get("at");
    if (v === null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(-600, Math.min(600, n)) : null;
  } catch {
    return null;
  }
}

export function useAt(): number | null {
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const first = window.setTimeout(() => setAt(readAt()), 0);
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const d = e.data as { type?: string; at?: unknown };
      if (d?.type !== AT_MSG || typeof d.at !== "number" || !Number.isFinite(d.at)) return;
      setAt(d.at);
      for (const f of Array.from(document.querySelectorAll("iframe"))) {
        try {
          f.contentWindow?.postMessage({ type: AT_MSG, at: d.at }, window.location.origin);
        } catch {
          /* ignore */
        }
      }
    };
    window.addEventListener("message", onMsg);
    return () => {
      window.clearTimeout(first);
      window.removeEventListener("message", onMsg);
    };
  }, []);
  return at;
}

/** Virtual now: schedEnd + at (when both known), else the real clock. */
export function virtualNow(realNow: Date | null, schedEndIso: string | null | undefined, at: number | null): Date | null {
  if (at !== null && schedEndIso) return new Date(new Date(schedEndIso).getTime() + at * 60_000);
  return realNow;
}

/** Append ?at= to a same-origin URL when set. */
export function withAt(url: string, at: number | null): string {
  if (at === null) return url;
  return `${url}${url.includes("?") ? "&" : "?"}at=${at}`;
}
