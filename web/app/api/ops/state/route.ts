import { Redis } from "@upstash/redis";
import { connection } from "next/server";
import { defaultOpsState, sanitizeOpsState } from "@/lib/olflow";

// Shared ops state (emergency mode + per-screen signage settings).
// With Upstash configured: stored in Redis and shared across devices.
// Without it: "demo" mode — clients share state via localStorage +
// BroadcastChannel inside one browser, and this route stores nothing.

const KEY = "olflow:ops:state";
const NO_STORE = { "Cache-Control": "no-store" };

function redis(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? new Redis({ url, token }) : null;
}

const authRequired = () => Boolean(process.env.OPS_PASSCODE);

export async function GET() {
  await connection();
  const r = redis();
  if (!r) return Response.json({ ok: true, mode: "demo", auth_required: false, state: null }, { headers: NO_STORE });
  try {
    const raw = await r.get(KEY);
    const state = sanitizeOpsState(raw) ?? defaultOpsState();
    return Response.json({ ok: true, mode: "shared", auth_required: authRequired(), state }, { headers: NO_STORE });
  } catch {
    return Response.json({ ok: false, mode: "shared", auth_required: authRequired(), state: null, error: "store_unavailable" }, { headers: NO_STORE });
  }
}

export async function POST(req: Request) {
  const r = redis();
  if (!r) return Response.json({ ok: false, mode: "demo", error: "no_shared_store" }, { status: 409, headers: NO_STORE });

  const pass = process.env.OPS_PASSCODE;
  if (pass && req.headers.get("x-ops-passcode") !== pass) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "bad_json" }, { status: 400, headers: NO_STORE });
  }
  const state = sanitizeOpsState(body);
  if (!state) return Response.json({ ok: false, error: "bad_state" }, { status: 400, headers: NO_STORE });
  state.updated_at = new Date().toISOString();
  try {
    await r.set(KEY, state);
  } catch {
    return Response.json({ ok: false, error: "store_unavailable" }, { status: 503, headers: NO_STORE });
  }
  return Response.json({ ok: true, mode: "shared", state }, { headers: NO_STORE });
}
