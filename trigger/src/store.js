// Session reports in KV: one key per day, kept 14 days after its last write (FR-14.8).
export const KEEP_DAYS = 14;

export async function readReports(kv, day) {
  return (await kv.get(dayKey(day), "json")) ?? [];
}

export async function writeReports(kv, day, reports) {
  await kv.put(dayKey(day), JSON.stringify(reports), { expirationTtl: KEEP_DAYS * 24 * 3600 });
}

// Ids of deleted reports, kept as long as the reports were, so the daily job drops them
// from git too (FR-21.6).
export async function readDeleted(kv, day) {
  return (await kv.get(`deleted:${day}`, "json")) ?? [];
}

export async function markDeleted(kv, day, id) {
  const deleted = await readDeleted(kv, day);
  await kv.put(`deleted:${day}`, JSON.stringify([...deleted.filter((old) => old !== id), id]), { expirationTtl: KEEP_DAYS * 24 * 3600 });
}

// Every report KV still has, newest day first, each with its day.
export async function recentReports(kv, today) {
  const days = daysBack(today, KEEP_DAYS);
  const perDay = await Promise.all(days.map((day) => readReports(kv, day)));
  return perDay.flatMap((reports, i) => reports.map((report) => ({ day: days[i], ...report })));
}

export function daysBack(today, count) {
  const start = Date.parse(today);
  return Array.from({ length: count }, (_, back) => new Date(start - back * 86400e3).toISOString().slice(0, 10));
}

export function irishDay(now) {
  return now.toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
}

function dayKey(day) {
  return `sessions:${day}`;
}
