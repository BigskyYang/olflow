import { Redis } from "@upstash/redis";
import { connection } from "next/server";
import { SCREENS } from "@/lib/olflow";
import type { Heartbeat } from "@/lib/types";

// Per-screen "I received state X" signal so Ops can show "수신 확인 N/M 화면".
// Shared mode only (Upstash); in demo mode clients use localStorage.
const KEY = "olflow:ops:heartbeat";
const NO_STORE = { "Cache-Control": "no-store" };
const IDS = new Set(SCREENS.map((s) => s.id));

function redis(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new Redis({ url, token }) : null;
}

export async function GET() {
  await connection();
  const r = redis();
  if (!r) return Response.json({ ok: true, mode: "demo", beats: {} }, { headers: NO_STORE });
  try {
    const raw = (await r.hgetall<Record<string, Heartbeat>>(KEY)) ?? {};
    const beats: Record<string, Heartbeat> = {};
    for (const [id, v] of Object.entries(raw)) if (IDS.has(id) && v && typeof v === "object") beats[id] = v;
    return Response.json({ ok: true, mode: "shared", beats }, { headers: NO_STORE });
  } catch {
    return Response.json({ ok: false, mode: "shared", beats: {} }, { headers: NO_STORE });
  }
}

export async function POST(req: Request) {
  const r = redis();
  if (!r) return Response.json({ ok: false, mode: "demo" }, { status: 409, headers: NO_STORE });
  let b: Record<string, unknown>;
  try {
    b = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false }, { status: 400, headers: NO_STORE });
  }
  const id = String(b.screen ?? "");
  if (!IDS.has(id)) return Response.json({ ok: false }, { status: 400, headers: NO_STORE });
  const beat: Heartbeat = {
    at: new Date().toISOString(),
    seen: typeof b.seen === "string" ? b.seen.slice(0, 40) : null,
    emergency: b.emergency === true,
  };
  try {
    await r.hset(KEY, { [id]: beat });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: NO_STORE });
  }
  return Response.json({ ok: true }, { headers: NO_STORE });
}
