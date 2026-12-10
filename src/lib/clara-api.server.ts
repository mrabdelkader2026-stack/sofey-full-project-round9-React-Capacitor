/**
 * Clara's /api backend on Lovable Cloud: same routes and JSON contract as the
 * original Express server (server.ts), with Cloud sign-in instead of Firebase.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "crypto";
import type { Database } from "@/integrations/supabase/types";

type Db = SupabaseClient<Database>;

/** Online AI calls allowed per account per day. */
export const DAILY_AI_LIMIT = 40;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (ai: any, body: unknown) => Promise<{ status: number; body: unknown }>;

const json = (status: number, body: unknown) => Response.json(body, { status });

function cors(request: Request, res: Response): Response {
  const origin = request.headers.get("origin");
  const extra = (process.env["ALLOWED_ORIGINS"] ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  const allowed = new Set(["https://localhost", "http://localhost", "capacitor://localhost", ...extra]);
  if (origin && allowed.has(origin)) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Vary", "Origin");
    res.headers.set("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Clara-Sync-Key");
    res.headers.set("Access-Control-Max-Age", "86400");
  }
  return res;
}

async function userClient(request: Request): Promise<{ db: Db; uid: string } | null> {
  const auth = request.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (!m?.[1]) return null;
  const db = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, {
    global: { headers: { Authorization: `Bearer ${m[1]}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.auth.getUser(m[1]);
  if (error || !data.user) return null;
  return { db, uid: data.user.id };
}

function sign(uid: string, secret: string) {
  return createHmac("sha256", secret).update(uid).digest("base64url");
}
export function syncKeyFor(uid: string): string | null {
  const secret = process.env["SYNC_SECRET"];
  if (!secret) return null;
  return `${Buffer.from(uid).toString("base64url")}.${sign(uid, secret)}`;
}
export function uidFromSyncKey(key: string | null): string | null {
  const secret = process.env["SYNC_SECRET"];
  if (!secret || !key) return null;
  const [encUid, mac] = key.split(".");
  if (!encUid || !mac) return null;
  const uid = Buffer.from(encUid, "base64url").toString("utf8");
  if (!/^[0-9a-f-]{36}$/i.test(uid)) return null;
  const a = Buffer.from(mac), b = Buffer.from(sign(uid, secret));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return uid;
}

export function buildActivityEntry(body: Record<string, unknown>) {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return {
    id: `wh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: typeof body["date"] === "string" && body["date"] ? String(body["date"]).slice(0, 10) : new Date().toISOString().slice(0, 10),
    activityType: String(body["activityType"] || body["type"] || "Steps").slice(0, 60),
    durationMinutes: num(body["durationMinutes"]),
    steps: num(body["steps"]),
    calories: num(body["calories"]),
    distanceKm: num(body["distanceKm"]),
    avgHeartRate: num(body["avgHeartRate"]) ?? num(body["heartRate"]),
    sleepHours: num(body["sleepHours"]),
    source: "webhook",
    notes: typeof body["notes"] === "string" ? String(body["notes"]).slice(0, 500) : "Synced from Android bridge",
    createdAt: new Date().toISOString(),
  };
}

/** Webhook insert: caller proved identity with an HMAC sync key, so write with the admin client. */
export async function insertSyncedActivity(uid: string, body: Record<string, unknown>) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const entry = buildActivityEntry(body);
  const { error } = await supabaseAdmin.from("clara_activity").insert({ user_id: uid, entry });
  if (error) throw error;
  return entry;
}

function cleanMemory(input: Record<string, unknown>) {
  const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
  const facts = (Array.isArray(input["facts"]) ? input["facts"] : []).slice(0, 80).map((f) => str(f, 240)).filter(Boolean);
  const moments = (Array.isArray(input["moments"]) ? input["moments"] : [])
    .slice(-40)
    .map((m) => ({ date: str((m as Record<string, unknown>)?.["date"], 40), text: str((m as Record<string, unknown>)?.["text"], 400) }))
    .filter((m) => m.text);
  return { summary: str(input["summary"], 3000), facts, moments, updatedAt: new Date().toISOString() };
}

async function saveMemory(db: Db, uid: string, input: Record<string, unknown>) {
  const mem = cleanMemory(input);
  const { error } = await db.from("clara_memories").upsert({
    user_id: uid, summary: mem.summary, facts: mem.facts, moments: mem.moments, updated_at: mem.updatedAt,
  });
  if (error) throw error;
  return mem;
}

async function loadMemory(db: Db, uid: string) {
  const { data } = await db.from("clara_memories").select("summary,facts,moments,updated_at").eq("user_id", uid).maybeSingle();
  return data ? { summary: data.summary, facts: data.facts, moments: data.moments, updatedAt: data.updated_at } : null;
}

export async function handleClaraApi(request: Request, splat: string): Promise<Response> {
  if (request.method === "OPTIONS") return cors(request, new Response(null, { status: 204 }));
  return cors(request, await route(request, `/api/${splat}`.replace(/\/+$/, "") || "/api"));
}

async function route(request: Request, path: string): Promise<Response> {
  const method = request.method.toUpperCase();
  if (path === "/api/health") return json(200, { status: "ok" });

  let body: Record<string, unknown> = {};
  if (method !== "GET" && method !== "DELETE") {
    try { body = ((await request.json()) as Record<string, unknown>) ?? {}; } catch { body = {}; }
  }

  // Wearable bridge: a valid per-user sync key replaces sign-in.
  if (method === "POST" && path === "/api/activity/sync") {
    const uid = uidFromSyncKey(request.headers.get("x-clara-sync-key"));
    if (uid) return json(201, { status: "synced", entry: await insertSyncedActivity(uid, body) });
  }

  const session = await userClient(request);
  if (!session) return json(401, { error: "Sign-in required.", code: 401 });
  const { db, uid } = session;

  if (path.startsWith("/api/books") && method === "GET") {
    const { booksRoute } = await import("@/clara/lib/booksCore");
    const url = new URL(request.url);
    const out = await booksRoute(path.slice("/api/books".length) || "/", url.searchParams);
    return out ? json(out.status, out.body) : json(404, { error: "Not found." });
  }

  if (path === "/api/memory") {
    if (method === "GET") return json(200, { memory: await loadMemory(db, uid) });
    if (method === "PUT") return json(200, { memory: await saveMemory(db, uid, (body["memory"] ?? {}) as Record<string, unknown>) });
    if (method === "DELETE") { await db.from("clara_memories").delete().eq("user_id", uid); return json(200, { ok: true }); }
  }

  if (path === "/api/activity/sync") {
    if (method === "GET") {
      const { data } = await db.from("clara_activity").select("entry").eq("user_id", uid).order("created_at", { ascending: false }).limit(100);
      return json(200, { entries: (data ?? []).map((r) => r.entry) });
    }
    if (method === "POST") {
      const entry = buildActivityEntry(body);
      const { error } = await db.from("clara_activity").insert({ user_id: uid, entry });
      if (error) return json(500, { error: "Could not save activity.", code: 500 });
      return json(201, { status: "synced", entry });
    }
    if (method === "DELETE") { await db.from("clara_activity").delete().eq("user_id", uid); return json(200, { status: "cleared" }); }
  }

  if (path === "/api/activity/sync-key" && method === "GET") {
    const key = syncKeyFor(uid);
    if (!key) return json(501, { error: "SYNC_SECRET is not configured on the server.", code: 501 });
    return json(200, { key, header: "X-Clara-Sync-Key", url: "/api/public/activity/sync" });
  }

  const core = await import("@/clara/lib/claraCore");
  const handlers: Record<string, Handler> = {
    "/api/assistant/chat": core.chatHandler,
    "/api/assistant/tts": core.ttsHandler,
    "/api/audiobook/tts": core.audiobookTtsHandler,
    "/api/assistant/multi-voice-briefing": core.multiVoiceHandler,
    "/api/assistant/transcribe": core.transcribeHandler,
    "/api/assistant/activity": core.activityHandler,
    "/api/memory/condense": core.condenseMemoryHandler,
  };
  const handler = handlers[path];
  if (!handler || method !== "POST") return json(404, { error: "Not found." });
  // Daily per-account cap on online AI calls, to protect free daily credit.
  const { data: allowed } = await db.rpc("clara_use_ai", { p_limit: DAILY_AI_LIMIT });
  if (allowed !== true) {
    return json(429, { error: "Today's online AI limit is used up. Clara will answer on this device until tomorrow.", code: 429, budget: true });
  }
  const { makeGatewayAI } = await import("./clara-gateway.server");
  const ai = makeGatewayAI();
  const input = path === "/api/assistant/chat" ? await sanitizeChatBody(db, uid, body) : body;
  const out = await handler(ai, input);
  if (path === "/api/memory/condense" && out.status === 200) {
    return json(200, await saveMemory(db, uid, out.body as Record<string, unknown>));
  }
  return json(out.status, out.body);
}

// Validates the chat request so callers cannot rewrite the assistant's core instructions.
const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]+/g, " ").slice(0, max) : "");
const num = (v: unknown, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(10, Math.max(1, Math.round(n))) : d; };
const arr = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n) : []);
const MODES = new Set(["adaptive", "assistant", "companion", "girlfriend"]);

async function sanitizeChatBody(db: Db, uid: string, b: Record<string, unknown>) {
  const persona = (b["persona"] ?? {}) as Record<string, unknown>;
  const name = str(persona["name"], 40).replace(/[^\p{L}\p{N} .'-]/gu, "").trim() || "Sofey";
  const history = arr(b["history"], 12).map((t) => {
    const turn = (t ?? {}) as Record<string, unknown>;
    return { role: turn["role"] === "assistant" ? "assistant" : "user", text: str(turn["text"], 2000) };
  }).filter((t) => t.text);
  const partnerIn = (b["partner"] ?? {}) as Record<string, unknown>;
  const partner: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(partnerIn).slice(0, 20)) {
    if (typeof v === "boolean" || typeof v === "number") partner[k] = v;
    else if (typeof v === "string") partner[k] = str(v, 80);
  }
  // Long-term memory comes from the user's saved record, never from the request.
  const mem = await loadMemory(db, uid);
  const memory = mem ? str([mem.summary, JSON.stringify(mem.facts ?? [])].filter(Boolean).join("\n"), 4000) : "";
  const mode = typeof b["mode"] === "string" && MODES.has(b["mode"]) ? b["mode"] : "girlfriend";
  return {
    message: str(b["message"], 4000),
    mode,
    persona: { name, warmth: num(persona["warmth"], 8), humor: num(persona["humor"], 6), conciseness: num(persona["conciseness"], 7), learningEnabled: true },
    partner,
    history,
    memory,
    bond: str(b["bond"], 1500),
    activity: str(b["activity"], 40),
    userTimeZone: str(b["userTimeZone"], 60),
    smartHomeDevices: arr(b["smartHomeDevices"], 30),
    tasks: arr(b["tasks"], 12),
    preferences: arr(b["preferences"], 30),
    calendarSummary: arr(b["calendarSummary"], 8),
    contactsSummary: arr(b["contactsSummary"], 15),
    activitySummary: typeof b["activitySummary"] === "object" && b["activitySummary"] ? b["activitySummary"] : {},
  };
}
