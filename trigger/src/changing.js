// PUT /sessions/<id>?day=: the phone that sent a report changes it for 7 days, e.g. Back in
// and rating it later (FR-19.2). The report keeps its `sent` and gets a `changed` time.
import { checkReport } from "./check.js";
import { ONE_REPORT_METHODS, ownReport, targetOf } from "./deleting.js";
import { allowedOrigin, reply, utcMinute, writeHeaders } from "./http.js";
import { notePhone } from "./phones.js";
import { irishDay, readReports, statusOf, writeReports } from "./store.js";

export async function answerChange(request, env, now = new Date(), fetchFn = fetch) {
  const origin = allowedOrigin(request, env);
  const headers = writeHeaders(origin, ONE_REPORT_METHODS);
  const target = targetOf(request.url);
  if (!target) return reply({ error: "Use /sessions/<id>?day=YYYY-MM-DD" }, 400, headers);
  const body = await request.json().catch(() => null);
  const owned = await ownReport(body, env, now, origin, fetchFn, target);
  if (owned.error) return reply({ error: owned.error }, owned.status, headers);
  const checked = checkReport(body, irishDay(now));
  if (checked.error) return reply({ error: checked.error }, 400, headers);
  if (body.day !== target.day) return reply({ error: "A report stays on its day" }, 400, headers);
  const changed = { id: target.id, ...checked.report, sent: owned.report.sent, changed: utcMinute(now), phone: owned.phone };
  const reports = await readReports(env.OBS, target.day);
  await writeReports(env.OBS, target.day, reports.map((r) => (r.id === target.id ? changed : r)), owned.phones);
  await notePhone(env.OBS, owned.phones, owned.phone, checked.report.who, now);
  return reply({ id: target.id, phone: statusOf(owned.phones, owned.phone) }, 200, headers);
}
