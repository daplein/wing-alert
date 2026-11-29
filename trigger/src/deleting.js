// DELETE /sessions/<id>?day=: a phone deletes its own report within 7 days, David any
// report with the admin token (FR-21.4, FR-21.5). The id is kept so it stays deleted (FR-21.6).
import { dayOk } from "./check.js";
import { allowedOrigin, reply, writeHeaders } from "./http.js";
import { isAdmin, statusOf } from "./phones.js";
import { underCap, vetPhone } from "./sessions.js";
import { irishDay, markDeleted, readReports, writeReports } from "./store.js";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function answerDelete(request, env, now = new Date(), fetchFn = fetch) {
  const headers = writeHeaders(allowedOrigin(request, env), "DELETE, OPTIONS");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "DELETE") return reply({ error: "Use DELETE" }, 405, headers);
  const url = new URL(request.url);
  const id = decodeURIComponent(url.pathname.split("/")[2] ?? "");
  const day = url.searchParams.get("day") ?? "";
  if (!id || !DAY.test(day)) return reply({ error: "Use DELETE /sessions/<id>?day=YYYY-MM-DD" }, 400, headers);
  const refused = await refusal(request, env, now, fetchFn, { id, day });
  if (refused) return reply({ error: refused.error }, refused.status, headers);
  const reports = await readReports(env.OBS, day);
  await writeReports(env.OBS, day, reports.filter((report) => report.id !== id));
  await markDeleted(env.OBS, day, id);
  return reply({ id, deleted: true }, 200, headers);
}

// Null when this caller may delete this report; otherwise { status, error }.
async function refusal(request, env, now, fetchFn, { id, day }) {
  const admin = request.headers.has("Authorization");
  if (admin && !(await isAdmin(request, env))) return { status: 401, error: "Wrong admin token" };
  const vetted = admin ? null : await vetPhone(await request.json().catch(() => null), env, allowedOrigin(request, env), fetchFn);
  if (vetted?.error) return vetted;
  const report = (await readReports(env.OBS, day)).find((r) => r.id === id);
  if (!report) return { status: 404, error: "No such report" };
  if (admin) return null;
  if (report.phone !== vetted.phone) return { status: 403, error: "Only the phone that sent a report can delete it" };
  if (!dayOk(day, irishDay(now))) return { status: 403, error: "Reports can only be deleted for 7 days" };
  if (!(await underCap(env.OBS, now, statusOf(vetted.phones, vetted.phone)))) return { status: 429, error: "Too many changes today, try tomorrow" };
  return null;
}
