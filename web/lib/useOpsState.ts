"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { defaultOpsState, OPS_CONFIG, sanitizeOpsState, SCREENS } from "./olflow";
import type { Heartbeat, OpsState } from "./types";

// Demo mode: one browser shares state across tabs via localStorage + BroadcastChannel.
const LS_KEY = "olflow.ops.state";
const HB_KEY = "olflow.ops.heartbeat";
const CHANNEL = "olflow-ops";

export type OpsMode = "loading" | "shared" | "demo";

function readLocal(): OpsState {
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    return (raw && sanitizeOpsState(JSON.parse(raw))) || defaultOpsState();
  } catch {
    return defaultOpsState();
  }
}

/**
 * @param fast shared mode only: poll every ops_poll_fast_sec during a show window,
 *             else ops_poll_slow_sec (Upstash free-tier budget). Demo mode always polls
 *             localStorage every ops_poll_sec.
 */
export function useOpsState(fast = true) {
  const [mode, setMode] = useState<OpsMode>("loading");
  const [authRequired, setAuthRequired] = useState(false);
  const [state, setState] = useState<OpsState>(defaultOpsState);
  /** ms timestamp of the last successful state read (demo: always fresh) */
  const [lastOkAt, setLastOkAt] = useState<number>(0);
  const modeRef = useRef<OpsMode>("loading");

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let bc: BroadcastChannel | null = null;
    const demoPollMs = OPS_CONFIG.ops_poll_sec * 1000;
    const pollMs = (fast ? OPS_CONFIG.ops_poll_fast_sec : OPS_CONFIG.ops_poll_slow_sec) * 1000;

    const onStorage = (e: StorageEvent) => {
      if (e.key === LS_KEY) setState(readLocal());
    };
    const startDemo = () => {
      modeRef.current = "demo";
      setMode("demo");
      setState(readLocal());
      setLastOkAt(Date.now());
      try {
        bc = new BroadcastChannel(CHANNEL);
        bc.onmessage = (ev) => {
          const s = sanitizeOpsState(ev.data);
          if (s) setState(s);
        };
      } catch {
        bc = null;
      }
      window.addEventListener("storage", onStorage);
      timer = window.setInterval(() => {
        setState(readLocal());
        setLastOkAt(Date.now());
      }, demoPollMs);
    };

    const pollShared = async () => {
      try {
        const r = await fetch("/api/ops/state", { cache: "no-store" });
        const j = (await r.json()) as { ok: boolean; state: unknown };
        const s = sanitizeOpsState(j.state);
        if (cancelled) return;
        if (j.ok && s) {
          setState(s);
          setLastOkAt(Date.now());
        }
      } catch {
        /* keep lastOkAt; consumers decide when it is too old */
      }
    };

    (async () => {
      try {
        const r = await fetch("/api/ops/state", { cache: "no-store" });
        const j = (await r.json()) as { ok: boolean; mode: "shared" | "demo"; auth_required: boolean; state: unknown };
        if (cancelled) return;
        if (j.mode === "shared") {
          modeRef.current = "shared";
          setMode("shared");
          setAuthRequired(Boolean(j.auth_required));
          const s = sanitizeOpsState(j.state);
          if (j.ok && s) {
            setState(s);
            setLastOkAt(Date.now());
          }
          timer = window.setInterval(pollShared, pollMs);
        } else startDemo();
      } catch {
        // First contact failed: shared or not is unknown → treat as failed (lastOkAt stays 0).
        if (cancelled) return;
        modeRef.current = "shared";
        setMode("shared");
        timer = window.setInterval(pollShared, pollMs);
      }
    })();

    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      window.removeEventListener("storage", onStorage);
      bc?.close();
    };
  }, [fast]);

  /** Publish a new state. Returns an error code or null. */
  const publish = useCallback(async (next: OpsState, passcode?: string): Promise<string | null> => {
    const stamped = { ...next, updated_at: new Date().toISOString() };
    if (modeRef.current === "shared") {
      try {
        const r = await fetch("/api/ops/state", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(passcode ? { "x-ops-passcode": passcode } : {}) },
          body: JSON.stringify(stamped),
        });
        const j = (await r.json()) as { ok: boolean; state?: unknown; error?: string };
        if (!j.ok) return j.error ?? `http_${r.status}`;
        const s = sanitizeOpsState(j.state);
        if (s) setState(s);
        return null;
      } catch {
        return "network";
      }
    }
    try {
      window.localStorage.setItem(LS_KEY, JSON.stringify(stamped));
    } catch {
      /* storage blocked: still broadcast */
    }
    try {
      const bc = new BroadcastChannel(CHANNEL);
      bc.postMessage(stamped);
      bc.close();
    } catch {
      /* no BroadcastChannel */
    }
    setState(stamped);
    return null;
  }, []);

  return { mode, authRequired, state, lastOkAt, publish };
}

/** True when the shared state has not been read for too long (≥ ops_fail_after_sec and ≥ 2.5 polls). */
export function opsLinkFailed(mode: OpsMode, lastOkAt: number, nowMs: number, fast = true): boolean {
  if (mode !== "shared") return false;
  const poll = fast ? OPS_CONFIG.ops_poll_fast_sec : OPS_CONFIG.ops_poll_slow_sec;
  return nowMs - lastOkAt > Math.max(OPS_CONFIG.ops_fail_after_sec, poll * 2.5) * 1000;
}

// ---- heartbeats ----

function readLocalBeats(): Record<string, Heartbeat> {
  try {
    const raw = window.localStorage.getItem(HB_KEY);
    const o = raw ? (JSON.parse(raw) as Record<string, Heartbeat>) : {};
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

export async function sendHeartbeat(mode: OpsMode, screen: string, seen: string | null, emergency: boolean) {
  if (mode === "demo") {
    try {
      const all = readLocalBeats();
      all[screen] = { at: new Date().toISOString(), seen, emergency };
      window.localStorage.setItem(HB_KEY, JSON.stringify(all));
    } catch {
      /* ignore */
    }
    return;
  }
  if (mode === "shared") {
    try {
      await fetch("/api/ops/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ screen, seen, emergency }),
      });
    } catch {
      /* ignore */
    }
  }
}

/** Ops side: poll heartbeats and count screens that applied the latest state. */
export function useHeartbeats(mode: OpsMode, stateUpdatedAt: string | null, fast = true) {
  const [beats, setBeats] = useState<Record<string, Heartbeat>>({});
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (mode === "loading") return;
    let cancelled = false;
    const load = async () => {
      setNow(Date.now());
      if (mode === "demo") return setBeats(readLocalBeats());
      try {
        const r = await fetch("/api/ops/heartbeat", { cache: "no-store" });
        const j = (await r.json()) as { beats: Record<string, Heartbeat> };
        if (!cancelled) setBeats(j.beats ?? {});
      } catch {
        /* keep last */
      }
    };
    const first = window.setTimeout(load, 0);
    const t = window.setInterval(load, (mode === "shared" ? (fast ? OPS_CONFIG.ops_poll_fast_sec : OPS_CONFIG.ops_poll_slow_sec) : OPS_CONFIG.ops_poll_sec) * 1000);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(t);
    };
  }, [mode, fast]);

  const within = Math.max(OPS_CONFIG.heartbeat_ok_within_sec, (fast ? OPS_CONFIG.heartbeat_sec : OPS_CONFIG.ops_poll_slow_sec) * 2.5) * 1000;
  const status = SCREENS.map((s) => {
    const b = beats[s.id];
    const alive = !!b && now - new Date(b.at).getTime() <= within;
    const applied = alive && (stateUpdatedAt === null || b.seen === stateUpdatedAt);
    return { id: s.id, alive, applied, at: b?.at ?? null };
  });
  return { status, applied: status.filter((x) => x.applied).length, total: SCREENS.length };
}
