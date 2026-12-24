// DELETE /sessions/<id>?day=: a phone deletes its own report within 7 days, David any
// report with the admin token (FR-21.4, FR-21.5). The id is kept so it stays deleted (FR-21.6).
import { dayOk } from "./check.js";
import { allowedOrigin, reply, writeHeaders } from "./http.js";
import { isAdmin, loadPhones } from "./phones.js";
import { underCap, vetPhone } from "./sessions.js";
import { irishDay, markDeleted, markLate, readReports, statusOf, writeReports } from "./store.js";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const ONE_REPORT_METHODS = "PUT, DELETE, OPTIONS";

export async function answerDelete(request, env, now = new Date(), fetchFn = fetch) {
  const origin = allowedOrigin(request, env);
  const headers = writeHeaders(origin, ONE_REPORT_METHODS);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "DELETE") return reply({ error: "Use PUT or DELETE" }, 405, headers);
  const target = targetOf(request.url);
  if (!target) return reply({ error: "Use /sessions/<id>?day=YYYY-MM-DD" }, 400, headers);
  const refused = await refusal(request, env, now, origin, fetchFn, target);
  if (refused) return reply({ error: refused.error }, refused.status, headers);
  const reports = await readReports(env.OBS, target.day);
  await writeReports(env.OBS, target.day, reports.filter((report) => report.id !== target.id), await loadPhones(env.OBS));
  await markDeleted(env.OBS, target.day, target.id);
  await markLate(env.OBS, [target.day], irishDay(now)); // so git drops it too, however old (FR-29.2)
  return reply({ id: target.id, deleted: true }, 200, headers);
}

// The report a /sessions/<id>?day= address names, or null.
export function targetOf(address) {
  const url = new URL(address);
  const id = decodeURIComponent(url.pathname.split("/")[2] ?? "");
  const day = url.searchParams.get("day") ?? "";
  return id && DAY.test(day) ? { id, day } : null;
}

// Null when this caller may delete this report; otherwise { status, error }.
async function refusal(request, env, now, origin, fetchFn, target) {
  if (!request.headers.has("Authorization")) {
    const owned = await ownReport(await request.json().catch(() => null), env, now, origin, fetchFn, target);
    return owned.error ? owned : null;
  }
  if (!(await isAdmin(request, env))) return { status: 401, error: "Wrong admin token" };
  const known = (await readReports(env.OBS, target.day)).some((r) => r.id === target.id);
  return known ? null : { status: 404, error: "No such report" };
}

// A phone may change or delete a report only if it sent it, for 7 days, under the daily
// cap (FR-18.3, FR-18.7, FR-21.4). Returns { status, error } or { report, phone, phones }.
export async function ownReport(body, env, now, origin, fetchFn, { id, day }) {
  const vetted = await vetPhone(body, env, origin, fetchFn);
  if (vetted.error) return vetted;
  const report = (await readReports(env.OBS, day)).find((r) => r.id === id);
  if (!report) return { status: 404, error: "No such report" };
  if (report.phone !== vetted.phone) return { status: 403, error: "Only the phone that sent a report can change it" };
  if (!dayOk(day, irishDay(now))) return { status: 403, error: "Reports can only be changed for 7 days" };
  if (!(await underCap(env.OBS, now, statusOf(vetted.phones, vetted.phone)))) return { status: 429, error: "Too many changes today, try tomorrow" };
  return { ...vetted, report };
}
