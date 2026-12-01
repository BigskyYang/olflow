"use client";

import { useEffect, useState } from "react";
import { OPS_CONFIG, pickEvent } from "./olflow";
import type { EventIndexItem, Forecast } from "./types";

export type FeedStatus = "loading" | "ok" | "no_event" | "no_forecast" | "stale";

export interface Feed {
  status: FeedStatus;
  event: EventIndexItem | null;
  fc: Forecast | null;
  now: Date;
}

const ID_RE = /^[0-9]{8}-[0-9]{4}-[A-Z0-9_]+$/;

/**
 * Loads the static forecast JSON from /data (so newly deployed files are
 * picked up), refreshing every `signage_refresh_sec`. `eventId` wins; else the
 * nearest upcoming/in-progress event from events_index.json.
 */
export function useFeed(eventId: string | null): Feed {
  const [feed, setFeed] = useState<Feed>({ status: "loading", event: null, fc: null, now: new Date(0) });

  useEffect(() => {
    let cancelled = false;
    let lastOk = 0;
    let last: { event: EventIndexItem | null; fc: Forecast | null } = { event: null, fc: null };

    const load = async () => {
      const now = new Date();
      try {
        const evRes = await fetch("/data/events_index.json", { cache: "no-store" });
        if (!evRes.ok) throw new Error("index");
        const events = (await evRes.json()) as EventIndexItem[];
        if (eventId && !ID_RE.test(eventId)) {
          // A malformed ?event= is an error, not "pick the nearest one".
          lastOk = Date.now();
          if (!cancelled) setFeed({ status: "no_forecast", event: null, fc: null, now });
          return;
        }
        const wanted = eventId;
        const event = wanted ? (events.find((e) => e.event_id === wanted) ?? null) : pickEvent(events, now);
        if (!event && !wanted) {
          last = { event: null, fc: null };
          lastOk = Date.now();
          if (!cancelled) setFeed({ status: "no_event", event: null, fc: null, now });
          return;
        }
        const id = event?.event_id ?? wanted!;
        const fcRes = await fetch(`/data/forecast/${id}.json`, { cache: "no-store" });
        const fc = fcRes.ok ? ((await fcRes.json()) as Forecast) : null;
        last = { event, fc };
        lastOk = Date.now();
        if (!cancelled) setFeed({ status: fc && fc.gates?.length ? "ok" : "no_forecast", event, fc, now });
      } catch {
        const stale = Date.now() - lastOk > OPS_CONFIG.stale_after_sec * 1000;
        if (!cancelled) setFeed({ status: stale || !last.fc ? "stale" : "ok", ...last, now });
      }
    };

    load();
    const t = window.setInterval(load, OPS_CONFIG.signage_refresh_sec * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [eventId]);

  return feed;
}

/** Ticking clock (default every 15 s). */
export function useNow(intervalMs = 15_000): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = window.setTimeout(tick, 0);
    const t = window.setInterval(tick, intervalMs);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(t);
    };
  }, [intervalMs]);
  return now;
}
