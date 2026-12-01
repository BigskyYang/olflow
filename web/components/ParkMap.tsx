"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "./LangProvider";
import type { ParkSpot } from "@/lib/types";

export interface MapPoints {
  center: { lat: number; lng: number };
  gates: { id: string; name: string; name_en: string; lat: number; lng: number; approx?: boolean }[];
  stations: { id: string; name: string; name_en: string; lat: number; lng: number }[];
  venues: { code: string; name: string; name_en: string; lat: number; lng: number }[];
}

type Kind = "gate" | "station" | "spot" | "venue";
interface Pt {
  key: string;
  kind: Kind;
  label: string;
  lat: number;
  lng: number;
  color?: string;
}

const COLOR: Record<Kind, string> = {
  gate: "#1E3A8A",
  station: "#4B5563",
  spot: "#0E7490",
  venue: "#111827",
};

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    kakao?: any;
  }
}

const SDK_ID = "kakao-maps-sdk";
let sdkPromise: Promise<any> | null = null;

function loadKakao(appKey: string): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("ssr"));
  if (window.kakao?.maps?.LatLng) return Promise.resolve(window.kakao);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("timeout")), 8000);
    const done = () => {
      try {
        if (!window.kakao?.maps?.load) throw new Error("no sdk");
        window.kakao.maps.load(() => {
          window.clearTimeout(timer);
          resolve(window.kakao);
        });
      } catch (e) {
        window.clearTimeout(timer);
        reject(e);
      }
    };
    const existing = document.getElementById(SDK_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", done);
      existing.addEventListener("error", () => reject(new Error("load error")));
      return;
    }
    const s = document.createElement("script");
    s.id = SDK_ID;
    s.async = true;
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&autoload=false`;
    s.onload = done;
    s.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("load error"));
    };
    document.head.appendChild(s);
  }).catch((e) => {
    sdkPromise = null;
    throw e;
  });
  return sdkPromise;
}

function badge(label: string, kind: Kind, color?: string): HTMLElement {
  const el = document.createElement("div");
  el.textContent = label;
  el.style.cssText = `background:${color ?? COLOR[kind]};color:#fff;font-size:12px;font-weight:600;padding:3px 8px;border-radius:999px;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.3);transform:translateY(-4px)`;
  return el;
}

function StaticMap({ pts }: { pts: Pt[] }) {
  const lats = pts.map((p) => p.lat);
  const lngs = pts.map((p) => p.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const W = 320;
  const H = 220;
  const pad = 28;
  const x = (lng: number) => pad + ((lng - minLng) / (maxLng - minLng || 1)) * (W - pad * 2);
  const y = (lat: number) => pad + ((maxLat - lat) / (maxLat - minLat || 1)) * (H - pad * 2);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full rounded-xl bg-brand-soft" role="img" aria-label="schematic map">
      {pts.map((p) => {
        const cx = x(p.lng);
        // keep labels inside the viewBox near the left/right edges
        const anchor = cx < W * 0.25 ? "start" : cx > W * 0.75 ? "end" : "middle";
        const tx = anchor === "start" ? cx - 6 : anchor === "end" ? cx + 6 : cx;
        return (
          <g key={p.key}>
            <circle cx={cx} cy={y(p.lat)} r={5} fill={p.color ?? COLOR[p.kind]} />
            <text x={tx} y={y(p.lat) - 8} fontSize={9} textAnchor={anchor} fill="#0f172a">
              {p.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function ParkMap({
  points,
  spots,
  venueCode,
  title,
  gateStatus,
}: {
  points: MapPoints;
  spots: ParkSpot[];
  venueCode?: string;
  title: string;
  /** Optional per-gate status (id -> colour + word) shown on gate pins. */
  gateStatus?: Record<string, { color: string; word: string }>;
}) {
  const { t, lang } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"loading" | "kakao" | "fallback">("loading");
  const key = process.env.NEXT_PUBLIC_KAKAO_MAP_JS_KEY;

  const nm = (o: { name: string; name_en: string }) => (lang === "en" ? o.name_en : o.name);
  const pts: Pt[] = [
    ...points.gates.map((g) => ({
      key: `g-${g.id}`,
      kind: "gate" as const,
      label: gateStatus?.[g.id] ? `${nm(g)} · ${gateStatus[g.id].word}` : nm(g),
      color: gateStatus?.[g.id]?.color,
      lat: g.lat,
      lng: g.lng,
    })),
    ...points.stations.map((s) => ({ key: `s-${s.id}`, kind: "station" as const, label: nm(s), lat: s.lat, lng: s.lng })),
    ...points.venues
      .filter((v) => (venueCode ? v.code === venueCode : ["KSPO_DOME", "TICKETLINK_ARENA", "OLYMPIC_HALL"].includes(v.code)))
      .map((v) => ({ key: `v-${v.code}`, kind: "venue" as const, label: nm(v), lat: v.lat, lng: v.lng })),
    ...spots.map((s) => ({ key: `p-${s.id}`, kind: "spot" as const, label: nm(s), lat: s.lat, lng: s.lng })),
  ];
  const ptsKey = pts.map((p) => `${p.key}:${p.label}:${p.color ?? ""}`).join("|");

  useEffect(() => {
    if (!key) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no key: static fallback
      setMode("fallback");
      return;
    }
    let cancelled = false;
    const overlays: any[] = [];
    loadKakao(key)
      .then((kakao) => {
        if (cancelled || !ref.current) return;
        const map = new kakao.maps.Map(ref.current, {
          center: new kakao.maps.LatLng(points.center.lat, points.center.lng),
          level: 5,
        });
        for (const p of pts) {
          const ov = new kakao.maps.CustomOverlay({
            position: new kakao.maps.LatLng(p.lat, p.lng),
            content: badge(p.label, p.kind, p.color),
            yAnchor: 1,
          });
          ov.setMap(map);
          overlays.push(ov);
        }
        setMode("kakao");
      })
      .catch(() => !cancelled && setMode("fallback"));
    return () => {
      cancelled = true;
      overlays.forEach((o) => o.setMap(null));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pts captured via ptsKey
  }, [key, ptsKey, points.center.lat, points.center.lng]);

  const legend = (["gate", "station", "venue", "spot"] as Kind[]).filter((k) => pts.some((p) => p.kind === k));
  return (
    <section aria-labelledby="map-title" className="rounded-lg border border-line bg-white p-4">
      <h2 id="map-title" className="mb-2 text-lg font-bold">
        {title}
      </h2>
      <div className={mode === "fallback" ? "hidden" : "relative h-72 w-full overflow-hidden rounded-xl bg-canvas"}>
        <div ref={ref} className="absolute inset-0" />
        {mode === "loading" && <p className="absolute left-0 top-0 p-4 text-sm text-ink-2">{t("live.loading")}</p>}
      </div>
      {mode === "fallback" && (
        <>
          <StaticMap pts={pts} />
        </>
      )}
      <ul className="mt-2 flex flex-wrap gap-3 text-xs text-ink-2">
        {legend.map((k) => (
          <li key={k} className="flex items-center gap-1">
            <span
              aria-hidden
              className="inline-block h-3 w-3 rounded-full"
              style={{ background: k === "gate" && gateStatus ? "#C2410C" : COLOR[k] }}
            />
            {t(`map.${k}`)}
            {k === "gate" && gateStatus ? ` (${t("map.gateStatus")})` : ""}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] text-ink-2">
        {t("map.approx")} · {t("map.osm")}
      </p>
    </section>
  );
}
