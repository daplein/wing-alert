// Session reports: POST to log one, GET to read a day (FR-14.6 to FR-14.9, FR-18.3 to FR-18.7).
import { checkReport } from "./check.js";
import { allowedOrigin, readHeaders, reply, utcMinute, writeHeaders } from "./http.js";
import { loadPhones, notePhone, phoneId, waitingCount } from "./phones.js";
import { irishDay, readDeleted, readLate, readReports, statusOf, writeReports } from "./store.js";
import { passesBotCheck } from "./turnstile.js";

const DAILY_CAP = 100;
const LIVE_CACHE_SECONDS = 60; // who's on the water should be fresh (FR-19.3)
const WAITING_CAP = 20;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function answerSessions(request, env, now = new Date(), fetchFn = fetch) {
  const origin = allowedOrigin(request, env);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: writeHeaders(origin) });
  if (request.method === "POST") return logReport(request, env, now, origin, fetchFn);
  if (request.method === "GET") return readDay(new URL(request.url), env.OBS, irishDay(now));
  return reply({ error: "Use GET or POST" }, 405, readHeaders());
}

async function logReport(request, env, now, origin, fetchFn) {
  const headers = writeHeaders(origin);
  const body = await request.json().catch(() => null);
  const vetted = await vet(body, env, now, origin, fetchFn);
  if (vetted.error) return reply({ error: vetted.error }, vetted.status, headers);
  const { phone, phones, report } = vetted;
  const status = statusOf(phones, phone);
  if (!(await underCap(env.OBS, now, status))) return reply({ error: "Too many reports today, try tomorrow" }, 429, headers);
  const saved = await store(env.OBS, body.day, body.id, phone, { ...report, sent: utcMinute(now) }, phones);
  if (!saved) return reply({ error: "Only the phone that sent a report can change it" }, 403, headers);
  await notePhone(env.OBS, phones, phone, report.who, now);
  return reply({ id: saved, phone: status }, 200, headers);
}

// The checks in order: who may write at all, the bot check, the phone, then the report
// (FR-18.6). Returns { status, error } or what to store.
async function vet(body, env, now, origin, fetchFn) {
  const vetted = await vetPhone(body, env, origin, fetchFn);
  if (vetted.error) return vetted;
  const checked = checkReport(body, irishDay(now));
  return checked.error ? { status: 400, error: checked.error } : { ...vetted, report: checked.report };
}

// What every write from a phone needs: the Pages site, logging open, the bot check, a
// phone key, and a phone that isn't blocked (FR-18.3, FR-18.4, FR-18.6).
export async function vetPhone(body, env, origin, fetchFn) {
  if (!origin) return { status: 403, error: "Not allowed from this site" };
  if (env.SESSIONS_OPEN === "false") return { status: 503, error: "Logging is closed for now" };
  if (!(await passesBotCheck(body?.turnstile, env.TURNSTILE_SECRET, fetchFn))) {
    return { status: 403, error: "The bot check failed: reload the page and try again" };
  }
  const phone = await phoneId(body?.key);
  if (!phone) return { status: 400, error: "No phone key: reload the page and try again" };
  const phones = await loadPhones(env.OBS);
  if (statusOf(phones, phone) === "blocked") return { status: 403, error: "This phone can't send reports" };
  return { phone, phones };
}

// At most DAILY_CAP writes a day, of which WAITING_CAP from waiting phones (FR-18.7).
export async function underCap(kv, now, status) {
  const day = utcMinute(now).slice(0, 10);
  const counts = { all: `sessions-count:${day}`, waiting: `sessions-waiting:${day}` };
  const all = Number((await kv.get(counts.all)) ?? 0);
  const waiting = Number((await kv.get(counts.waiting)) ?? 0);
  if (all >= DAILY_CAP || (status === "waiting" && waiting >= WAITING_CAP)) {
    console.warn(`Session cap reached: ${all} reports today, ${waiting} from waiting phones`);
    return false;
  }
  const keep = { expirationTtl: 2 * 24 * 3600 };
  await kv.put(counts.all, String(all + 1), keep);
  if (status === "waiting") await kv.put(counts.waiting, String(waiting + 1), keep);
  return true;
}

// Sending again with the id the page got back replaces that report, but only from the
// phone that sent it (FR-14.6, FR-18.3). Returns the id, or null for someone else's.
export async function store(kv, day, id, phone, report, phones) {
  const stored = await readReports(kv, day);
  const old = typeof id === "string" ? stored.find((report) => report.id === id) : undefined;
  if (old && old.phone !== phone) return null;
  const keepId = old ? id : crypto.randomUUID();
  await writeReports(kv, day, [...stored.filter((report) => report.id !== keepId), { id: keepId, ...report, phone }], phones);
  return keepId;
}

// Approved phones' reports only, without the phone's id (FR-18.7); reports from before
// slice 18 have no phone and stay public. `waiting` counts phones for the daily run (FR-18.5),
// `deleted` lists ids the daily job must drop from git (FR-21.6), and `late` the days it must
// read again (FR-29.2).
async function readDay(url, kv, today) {
  const day = url.searchParams.get("day") ?? "";
  if (!DAY.test(day)) return reply({ error: "Use /sessions?day=YYYY-MM-DD" }, 400, readHeaders());
  const [reports, phones, deleted, late] = await Promise.all([readReports(kv, day), loadPhones(kv), readDeleted(kv, day), readLate(kv, today)]);
  const shown = reports.filter((report) => !report.phone || statusOf(phones, report.phone) === "approved");
  const sessions = shown.map(({ phone: _, ...report }) => report);
  return reply({ day, sessions, deleted, late: Object.keys(late).sort(), waiting: waitingCount(phones) }, 200, readHeaders(LIVE_CACHE_SECONDS));
}
