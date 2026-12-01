"use client";

import mapPoints from "@/data/map_points.json";
import parkShape from "@/data/park_shape.json";
import { STATUS_COLOR, STATUS_COLOR_LIGHT, type Status } from "@/lib/olflow";
import type { GateId } from "@/lib/types";

// Simple schematic map drawn from real coordinates (park outline and lakes simplified
// from OpenStreetMap, ODbL). Approximate positions get a dashed
// outline. Shared by signage, mobile and Ops.

export interface SketchPoint {
  id: string;
  label: string;
  lat: number;
  lng: number;
  approx?: boolean;
}
export interface SketchGate extends SketchPoint {
  status?: Status | null;
  rec?: boolean;
}

const BB = mapPoints.bbox as { south: number; north: number; west: number; east: number };
const W = 1320;
const H = Math.round((W * ((BB.north - BB.south) * 111_000)) / ((BB.east - BB.west) * 88_400));
const px = (p: { lat: number; lng: number }) => ({
  x: ((p.lng - BB.west) / (BB.east - BB.west)) * W,
  y: ((BB.north - p.lat) / (BB.north - BB.south)) * H,
});
const SHAPE = parkShape as { park: number[][] | null; lakes: { name: string; ring: number[][] }[] };
const ringPath = (ring: number[][]) =>
  ring.map(([lat, lng], i) => {
    const p = px({ lat, lng });
    return `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(" ") + " Z";
const PARK_D = SHAPE.park ? ringPath(SHAPE.park) : null;
const LAKES_D = SHAPE.lakes.map((l) => ringPath(l.ring));

// Free OpenStreetMap standard tiles (no API key; attribution required, light use only).
// Toned down with a CSS filter per theme so our own labels and pins stay dominant. Tiles are
// placed in sketch coordinates; over a park-sized area the Web Mercator vs. linear-latitude
// difference is negligible.
const TILE_FILTER = {
  dark: "invert(1) hue-rotate(180deg) grayscale(0.6) brightness(0.75) contrast(0.9)",
  light: "grayscale(0.35) brightness(1.04) contrast(0.92)",
};
const TILE_OPACITY = { dark: 0.6, light: 0.8 };
const TZ = 16;
const TN = 2 ** TZ;
const lng2tx = (lng: number) => ((lng + 180) / 360) * TN;
const lat2ty = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TN;
};
const tx2lng = (x: number) => (x / TN) * 360 - 180;
const ty2lat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / TN))) * 180) / Math.PI;
const unpx = (x: number, y: number) => ({ lng: BB.west + (x / W) * (BB.east - BB.west), lat: BB.north - (y / H) * (BB.north - BB.south) });

/** Square area around the view box, so letterboxed margins (meet) are covered by tiles too. */
function cover(vb: { x: number; y: number; w: number; h: number }) {
  const side = Math.max(vb.w, vb.h) * 1.8;
  return { x: vb.x + vb.w / 2 - side / 2, y: vb.y + vb.h / 2 - side / 2, w: side, h: side };
}

function tilesFor(vb: { x: number; y: number; w: number; h: number }) {
  const nw = unpx(vb.x, vb.y);
  const se = unpx(vb.x + vb.w, vb.y + vb.h);
  const [x0, x1] = [Math.floor(lng2tx(nw.lng)), Math.floor(lng2tx(se.lng))];
  const [y0, y1] = [Math.floor(lat2ty(nw.lat)), Math.floor(lat2ty(se.lat))];
  const out: { key: string; href: string; x: number; y: number; w: number; h: number }[] = [];
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 120) return out; // safety cap
  for (let tx = x0; tx <= x1; tx++)
    for (let ty = y0; ty <= y1; ty++) {
      const a = px({ lat: ty2lat(ty), lng: tx2lng(tx) });
      const b = px({ lat: ty2lat(ty + 1), lng: tx2lng(tx + 1) });
      out.push({ key: `${tx}-${ty}`, href: `https://tile.openstreetmap.org/${TZ}/${tx}/${ty}.png`, x: a.x, y: a.y, w: b.x - a.x + 0.6, h: b.y - a.y + 0.6 });
    }
  return out;
}

const THEME = {
  dark: { bg: "#13233A", park: "#1B2F4C", lake: "#21406A", ink: "#FFFFFF", sub: "#C3CEDC", halo: "#13233A", land: "#5B6B84", station: "#8FA3BF", hi: "#FFD400", here: "#FFFFFF" },
  light: { bg: "#EEF2F8", park: "#DDE6F2", lake: "#C7D8EE", ink: "#111827", sub: "#4B5563", halo: "#EEF2F8", land: "#94A3B8", station: "#64748B", hi: "#E5B800", here: "#1E3A8A" },
};

/** Status pin shape: light ●, moderate ▲, busy ■ (never colour alone). */
function StatusPin({ x, y, r, status, fill, stroke, dashed }: { x: number; y: number; r: number; status: Status | null | undefined; fill: string; stroke: string; dashed?: boolean }) {
  const common = { fill, stroke, strokeWidth: 4, strokeDasharray: dashed ? "8 6" : undefined };
  if (status === "moderate") return <path d={`M${x},${y - r * 1.15} L${x + r * 1.1},${y + r * 0.8} L${x - r * 1.1},${y + r * 0.8} Z`} {...common} strokeLinejoin="round" />;
  if (status === "busy") return <rect x={x - r * 0.9} y={y - r * 0.9} width={r * 1.8} height={r * 1.8} rx={r * 0.2} {...common} />;
  return <circle cx={x} cy={y} r={r} {...common} />;
}

const textW = (t: string, size: number) => [...t].reduce((a, c) => a + (/[ㄱ-힝]/.test(c) ? size : size * 0.58), 0);

export function ParkSketch({
  theme = "light",
  origin,
  gates,
  landmarks = [],
  stations = [],
  spots = [],
  screens = [],
  route = true,
  scale = 1,
  minLabel = 0,
  className = "",
  title,
  hereLabel = "여기",
  focus = false,
  routeTo = null,
  recCar = false,
  basemap = true,
}: {
  theme?: "dark" | "light";
  origin?: SketchPoint | null;
  gates: SketchGate[];
  landmarks?: SketchPoint[];
  stations?: SketchPoint[];
  spots?: SketchPoint[];
  screens?: SketchPoint[];
  /** draw the route line (vehicle-space screens / mobile only) */
  route?: boolean;
  /** label scale (1 = mobile-sized, 1.6+ for signage) */
  scale?: number;
  /** minimum label font size in viewBox units */
  minLabel?: number;
  className?: string;
  title: string;
  hereLabel?: string;
  /** crop the view to the drawn points (map-first mobile) */
  focus?: boolean;
  /** draw the route to this point instead of the recommended gate */
  routeTo?: { lat: number; lng: number } | null;
  /** put a car glyph in the recommended gate pin (pedestrian screens) */
  recCar?: boolean;
  /** draw free OSM-based basemap tiles under the sketch */
  basemap?: boolean;
}) {
  const T = THEME[theme];
  const pal = theme === "dark" ? STATUS_COLOR : STATUS_COLOR_LIGHT;
  const fs = Math.max(minLabel, 30 * scale);
  const rec = gates.find((g) => g.rec);
  const o = origin ? px(origin) : null;
  const r = routeTo ? px(routeTo) : rec ? px(rec) : null;
  const path =
    route && o && r
      ? (() => {
          const mx = (o.x + r.x) / 2;
          const my = (o.y + r.y) / 2;
          const k = 0.18;
          return `M${o.x},${o.y} Q${mx - (r.y - o.y) * k},${my + (r.x - o.x) * k} ${r.x},${r.y}`;
        })()
      : null;

  // view box: crop to points (focus) or the whole bbox with label margin
  let vb = { x: -40, y: -60 * scale, w: W + 80, h: H + 120 * scale };
  if (focus) {
    const all = [...gates, ...landmarks, ...stations, ...spots, ...screens, ...(origin ? [origin] : [])].map(px);
    if (all.length) {
      const pad = 110 * scale;
      const x0 = Math.min(...all.map((p) => p.x)) - pad;
      const x1 = Math.max(...all.map((p) => p.x)) + pad;
      const y0 = Math.min(...all.map((p) => p.y)) - pad;
      const y1 = Math.max(...all.map((p) => p.y)) + pad;
      vb = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
  }

  // greedy label placement: try above, below, right, left; skip overlaps
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  // reserve pin areas so labels avoid them
  const pins = [...gates, ...landmarks, ...stations, ...screens, ...spots, ...(origin ? [origin] : [])].map(px);
  for (const p of pins) placed.push({ x0: p.x - 20 * scale, y0: p.y - 20 * scale, x1: p.x + 20 * scale, y1: p.y + 20 * scale });
  const place = (x: number, y: number, text: string, size: number, gap: number) => {
    const w = textW(text, size);
    const h = size;
    const cands = [
      { cx: x, cy: y - gap, anchor: "middle" as const },
      { cx: x, cy: y + gap + h * 0.8, anchor: "middle" as const },
      { cx: x + gap + w / 2, cy: y + h * 0.35, anchor: "middle" as const },
      { cx: x - gap - w / 2, cy: y + h * 0.35, anchor: "middle" as const },
    ];
    for (const c of cands) {
      const box = { x0: c.cx - w / 2 - 4, y0: c.cy - h, x1: c.cx + w / 2 + 4, y1: c.cy + 6 };
      if (!placed.some((b) => !(box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1))) {
        placed.push(box);
        return c;
      }
    }
    const c = cands[0];
    placed.push({ x0: c.cx - w / 2, y0: c.cy - h, x1: c.cx + w / 2, y1: c.cy });
    return c;
  };
  // computed eagerly (not as a child component) so placement runs once per render
  const label = (key: string, { x, y, text, size, gap, fill = T.ink, weight = 600 }: { x: number; y: number; text: string; size: number; gap: number; fill?: string; weight?: number }) => {
    if (!text) return null;
    const c = place(x, y, text, size, gap);
    return (
      <text key={key} x={c.cx} y={c.cy} fontSize={size} fontWeight={weight} fill={fill} textAnchor={c.anchor} stroke={T.halo} strokeWidth={8 * scale} paintOrder="stroke" strokeLinejoin="round">
        {text}
      </text>
    );
  };

  // draw order: shapes first; labels after (important first so they win placement)
  const gateEls = gates.map((g) => {
    const p = px(g);
    const big = g.rec ? 1.5 : 1;
    return (
      <g key={g.id}>
        {g.rec && <circle cx={p.x} cy={p.y} r={36 * scale * big} fill="none" stroke={T.hi} strokeWidth={10 * scale} />}
        <StatusPin x={p.x} y={p.y} r={22 * scale * big} status={g.status} fill={g.status ? pal[g.status] : T.sub} stroke={T.halo} dashed={g.approx} />
        {g.rec && recCar && (
          <path
            transform={`translate(${p.x - 18 * scale},${p.y - 12 * scale}) scale(${0.36 * scale})`}
            d="M14 34 L24 12 Q27 6 34 6 H66 Q73 6 76 12 L86 34 Q96 36 96 46 V60 H4 V46 Q4 36 14 34 Z"
            fill={T.halo}
          />
        )}
      </g>
    );
  });

  const labels: React.ReactNode[] = [];
  // gates first (rec first)
  [...gates].sort((a, b) => Number(b.rec) - Number(a.rec)).forEach((g) => {
    const p = px(g);
    const big = g.rec ? 1.5 : 1;
    labels.push(label(`lg-${g.id}`, { x: p.x, y: p.y, text: g.label, size: fs * (g.rec ? 1.25 : 1), gap: 48 * scale * big, weight: 800 }));
  });
  if (o && origin && hereLabel) labels.push(label("lh", { x: o.x, y: o.y, text: hereLabel, size: fs * 1.05, gap: 36 * scale, weight: 800 }));
  landmarks.forEach((l) => {
    const p = px(l);
    labels.push(label(`ll-${l.id}`, { x: p.x, y: p.y, text: l.label, size: Math.max(minLabel, fs * 0.8), gap: 36 * scale, fill: T.sub }));
  });
  spots.forEach((s) => {
    const p = px(s);
    labels.push(label(`ls-${s.id}`, { x: p.x, y: p.y, text: s.label, size: Math.max(minLabel, fs * 0.75), gap: 28 * scale, fill: T.sub }));
  });
  screens.forEach((s) => {
    const p = px(s);
    labels.push(label(`lc-${s.id}`, { x: p.x, y: p.y, text: s.label, size: Math.max(minLabel, fs * 0.7), gap: 22 }));
  });
  stations.forEach((s) => {
    const p = px(s);
    labels.push(label(`lt-${s.id}`, { x: p.x, y: p.y, text: s.label, size: Math.max(minLabel, fs * 0.72), gap: 34 * scale, fill: T.sub }));
  });

  return (
    <svg viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} className={className} role="img" aria-label={title} preserveAspectRatio="xMidYMid meet">
      <title>{title}</title>
      <rect x={vb.x - 2000} y={vb.y - 2000} width={vb.w + 4000} height={vb.h + 4000} fill={T.bg} />
      {basemap &&
        (
          <g style={{ filter: TILE_FILTER[theme] }} opacity={TILE_OPACITY[theme]} aria-hidden>
            {tilesFor(cover(vb)).map((t) => (
              <image key={t.key} href={t.href} x={t.x} y={t.y} width={t.w} height={t.h} preserveAspectRatio="none" />
            ))}
          </g>
        )}
      {basemap ? (
        PARK_D && <path d={PARK_D} fill={T.park} opacity={0.35} />
      ) : (
        <>
          {PARK_D && <path d={PARK_D} fill={T.park} />}
          {LAKES_D.map((d, i) => (
            <path key={i} d={d} fill={T.lake} />
          ))}
        </>
      )}

      {/* north */}
      <g transform={`translate(${vb.x + vb.w - 60 * Math.max(1, scale * 0.8)},${vb.y + 70 * Math.max(1, scale * 0.8)})`} aria-hidden>
        <path d="M0,-34 L16,14 L0,4 L-16,14 Z" fill={T.sub} />
        <text x={0} y={48} fontSize={24 * Math.max(1, scale * 0.8)} textAnchor="middle" fill={T.sub}>
          N
        </text>
      </g>

      {landmarks.map((l) => {
        const p = px(l);
        return <rect key={l.id} x={p.x - 22 * scale} y={p.y - 22 * scale} width={44 * scale} height={44 * scale} rx={10 * scale} fill={T.land} strokeDasharray={l.approx ? "6 5" : undefined} stroke={l.approx ? T.sub : "none"} strokeWidth={3} />;
      })}
      {stations.map((s) => {
        const p = px(s);
        return (
          <g key={s.id}>
            <circle cx={p.x} cy={p.y} r={18 * scale} fill={T.station} strokeDasharray={s.approx ? "6 5" : undefined} stroke={T.halo} strokeWidth={4} />
            <text x={p.x} y={p.y + 8 * scale} fontSize={20 * scale} fontWeight={700} textAnchor="middle" fill={T.halo}>
              M
            </text>
          </g>
        );
      })}
      {spots.map((s) => {
        const p = px(s);
        return <circle key={s.id} cx={p.x} cy={p.y} r={12 * scale} fill="none" stroke={T.sub} strokeWidth={4} strokeDasharray={s.approx ? "6 5" : undefined} />;
      })}
      {path && <path d={path} fill="none" stroke={T.hi} strokeWidth={14 * scale} strokeLinecap="round" className="sketch-route" pathLength={1} />}
      {screens.map((s) => {
        const p = px(s);
        return <rect key={s.id} x={p.x - 20} y={p.y - 14} width={40} height={28} rx={6} fill={T.here} stroke={T.halo} strokeWidth={3} strokeDasharray={s.approx ? "5 4" : undefined} />;
      })}
      {gateEls}
      {o && origin && (
        <g>
          <circle cx={o.x} cy={o.y} r={30 * scale} fill={T.here} opacity={0.2} />
          <circle cx={o.x} cy={o.y} r={15 * scale} fill={T.here} stroke={T.halo} strokeWidth={5} strokeDasharray={origin.approx ? "6 5" : undefined} />
        </g>
      )}
      {labels}
    </svg>
  );
}

// ---- data helpers ----

const MP = mapPoints as unknown as {
  gates: { id: GateId; name: string; name_en: string; lat: number; lng: number; approx?: boolean }[];
  stations: { id: string; name: string; name_en: string; lat: number; lng: number; approx?: boolean }[];
  venues: { code: string; name: string; name_en: string; lat: number; lng: number; approx?: boolean }[];
};

export function sketchGates(lang: "ko" | "en", status: Partial<Record<GateId, Status | null>>, rec: GateId | null): SketchGate[] {
  return MP.gates.map((g) => ({ id: g.id, label: lang === "en" ? g.name_en : g.name, lat: g.lat, lng: g.lng, approx: g.approx, status: status[g.id] ?? null, rec: g.id === rec }));
}

export function sketchStations(lang: "ko" | "en", short = true): SketchPoint[] {
  return MP.stations.map((s) => ({
    id: s.id,
    label: short ? (lang === "en" ? s.name_en.replace(/\s*\(.*\)/, "") : s.name.replace(/\s*\(.*\)/, "")) : lang === "en" ? s.name_en : s.name,
    lat: s.lat,
    lng: s.lng,
    approx: s.approx,
  }));
}

export function sketchLandmarks(lang: "ko" | "en", codes: string[]): SketchPoint[] {
  return MP.venues
    .filter((v) => codes.includes(v.code))
    .map((v) => ({ id: v.code, label: lang === "en" ? v.name_en : v.name, lat: v.lat, lng: v.lng, approx: v.approx }));
}

export function gatePoint(id: GateId) {
  return MP.gates.find((g) => g.id === id) ?? null;
}
