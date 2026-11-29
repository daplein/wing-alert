// Session reports: POST to log one, GET to read a day (FR-14.6 to FR-14.9).
import { checkReport } from "./check.js";

const KEEP_SECONDS = 14 * 24 * 3600;
const DAILY_CAP = 50;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function answerSessions(request, env, now = new Date()) {
  const origin = allowedOrigin(request, env);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: writeHeaders(origin) });
  if (request.method === "POST") return logReport(request, env, now, origin);
  if (request.method === "GET") return readDay(new URL(request.url), env.OBS);
  return reply({ error: "Use GET or POST" }, 405, readHeaders());
}

async function logReport(request, env, now, origin) {
  const headers = writeHeaders(origin);
  if (!origin) return reply({ error: "Not allowed from this site" }, 403, headers);
  if (env.SESSIONS_OPEN === "false") return reply({ error: "Logging is closed for now" }, 503, headers);
  const body = await request.json().catch(() => null);
  const checked = checkReport(body, irishDay(now));
  if (checked.error) return reply({ error: checked.error }, 400, headers);
  if (!(await underCap(env.OBS, now))) {
    console.warn("Session cap reached: more than 50 reports today");
    return reply({ error: "Too many reports today, try tomorrow" }, 429, headers);
  }
  const id = await store(env.OBS, body.day, body.id, { ...checked.report, sent: utcMinute(now) });
  return reply({ id }, 200, headers);
}

// At most DAILY_CAP writes a day across everyone (FR-14.7).
async function underCap(kv, now) {
  const key = `sessions-count:${utcMinute(now).slice(0, 10)}`;
  const count = Number((await kv.get(key)) ?? 0);
  if (count >= DAILY_CAP) return false;
  await kv.put(key, String(count + 1), { expirationTtl: 2 * 24 * 3600 });
  return true;
}

// Sending again with the id the page got back replaces that report (FR-14.6).
export async function store(kv, day, id, report) {
  const stored = (await kv.get(dayKey(day), "json")) ?? [];
  const known = typeof id === "string" && stored.some((old) => old.id === id);
  const keepId = known ? id : crypto.randomUUID();
  const others = stored.filter((old) => old.id !== keepId);
  await kv.put(dayKey(day), JSON.stringify([...others, { id: keepId, ...report }]), {
    expirationTtl: KEEP_SECONDS,
  });
  return keepId;
}

async function readDay(url, kv) {
  const day = url.searchParams.get("day") ?? "";
  if (!DAY.test(day)) return reply({ error: "Use /sessions?day=YYYY-MM-DD" }, 400, readHeaders());
  const sessions = (await kv.get(dayKey(day), "json")) ?? [];
  return reply({ day, sessions }, 200, readHeaders());
}

// Writes only from the Pages site (FR-14.7); ALLOWED_ORIGINS adds a local one for testing.
function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : null;
}

function writeHeaders(origin) {
  return {
    "Content-Type": "application/json",
    ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function readHeaders() {
  return { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" };
}

function reply(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers });
}

export function irishDay(now) {
  return now.toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
}

function utcMinute(now) {
  return now.toISOString().slice(0, 16) + "Z";
}

function dayKey(day) {
  return `sessions:${day}`;
}
