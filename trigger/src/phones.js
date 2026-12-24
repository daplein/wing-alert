// Phones that send reports, by the SHA-256 of their phone key (FR-18.3, FR-18.4), and
// the admin side of the approve page (FR-18.5).
import { allowedOrigin, reply, sha256, utcMinute, writeHeaders } from "./http.js";
import { irishDay, markLate, readReports, recentReports, statusOf, writeReports } from "./store.js";

const PHONES_KEY = "phones";
const PHONE_KEY = /^[0-9a-f]{64}$/;
const STATUSES = ["waiting", "approved", "blocked"];

export async function loadPhones(kv) {
  return (await kv.get(PHONES_KEY, "json")) ?? {};
}

// The phone's id: the hash of the key the page made; null for a missing or odd key.
export async function phoneId(key) {
  return typeof key === "string" && PHONE_KEY.test(key) ? sha256(key) : null;
}

// A new phone joins as waiting; a known one keeps its status and takes its latest name.
export async function notePhone(kv, phones, id, name, now) {
  const known = phones[id];
  if (known && known.name === name) return;
  phones[id] = { name, status: known?.status ?? "waiting", first: known?.first ?? utcMinute(now) };
  await kv.put(PHONES_KEY, JSON.stringify(phones));
}

export function waitingCount(phones) {
  return Object.values(phones).filter((phone) => phone.status === "waiting").length;
}

// GET /phones and POST /phones/<id>, only with the admin token (FR-18.5).
export async function answerPhones(request, env, now = new Date()) {
  const headers = writeHeaders(allowedOrigin(request, env), "GET, POST, OPTIONS");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (!(await isAdmin(request, env))) return reply({ error: "Wrong or missing admin token" }, 401, headers);
  const id = new URL(request.url).pathname.split("/")[2];
  if (request.method === "GET" && !id) return reply(await listAll(env.OBS, now), 200, headers);
  if (request.method === "POST" && id) return setStatus(request, env.OBS, id, headers, now);
  return reply({ error: "Use GET /phones or POST /phones/<id>" }, 405, headers);
}

// Hashing both sides first makes the comparison take the same time whatever the guess.
export async function isAdmin(request, env) {
  const given = (request.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  if (!env.ADMIN_TOKEN || !given) return false;
  return (await sha256(given)) === (await sha256(env.ADMIN_TOKEN));
}

// Every phone with its reports, and every report KV still has with its phone's status,
// newest day first, for deleting (FR-21.5).
async function listAll(kv, now) {
  const [phones, reports] = await Promise.all([loadPhones(kv), recentReports(kv, irishDay(now))]);
  const bare = (report) => {
    const { phone: _, ...rest } = report;
    return rest;
  };
  return {
    phones: Object.entries(phones).map(([id, phone]) => ({ id, ...phone, reports: reports.filter((r) => r.phone === id).map(bare) })),
    reports: reports.map((r) => ({ ...bare(r), status: r.phone ? statusOf(phones, r.phone) : "approved" })),
  };
}

async function setStatus(request, kv, id, headers, now) {
  const body = await request.json().catch(() => null);
  if (!STATUSES.includes(body?.status)) return reply({ error: "Status: waiting, approved or blocked" }, 400, headers);
  const phones = await loadPhones(kv);
  if (!phones[id]) return reply({ error: "No such phone" }, 404, headers);
  phones[id].status = body.status;
  await kv.put(PHONES_KEY, JSON.stringify(phones));
  await settleDays(kv, id, phones, irishDay(now));
  return reply({ id, status: body.status }, 200, headers);
}

// Decided: this phone's days expire again (FR-29.1), and the daily job reads the approved
// ones however old they are (FR-29.2).
async function settleDays(kv, id, phones, today) {
  const days = [...new Set((await recentReports(kv, today)).filter((r) => r.phone === id).map((r) => r.day))];
  for (const day of days) await writeReports(kv, day, await readReports(kv, day), phones);
  if (statusOf(phones, id) === "approved") await markLate(kv, days, today);
}
