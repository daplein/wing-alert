// Session reports in KV: one key per day, kept 14 days after its last write (FR-14.8), or
// until David decides while one is from a waiting phone (FR-29.1).
export const KEEP_DAYS = 14;
const LATE_KEY = "late";

export async function readReports(kv, day) {
  return (await kv.get(dayKey(day), "json")) ?? [];
}

export async function writeReports(kv, day, reports, phones) {
  const waits = reports.some(({ phone }) => phone && statusOf(phones, phone) === "waiting");
  await kv.put(dayKey(day), JSON.stringify(reports), waits ? {} : { expirationTtl: KEEP_DAYS * 24 * 3600 });
}

export function statusOf(phones, id) {
  return phones[id]?.status ?? "waiting";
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

// Days the daily job must read again, however old: { day: when it was added } (FR-29.2).
export async function readLate(kv, today) {
  const late = (await kv.get(LATE_KEY, "json")) ?? {};
  const oldest = daysBack(today, KEEP_DAYS).at(-1);
  return Object.fromEntries(Object.entries(late).filter(([, added]) => added >= oldest));
}

export async function markLate(kv, days, today) {
  if (!days.length) return;
  const late = { ...(await readLate(kv, today)), ...Object.fromEntries(days.map((day) => [day, today])) };
  await kv.put(LATE_KEY, JSON.stringify(late), { expirationTtl: KEEP_DAYS * 24 * 3600 });
}

// The last 14 days are read by name, since KV's list can run a minute behind; older days
// only exist while something waits, or just after (FR-29.1).
async function daysHeld(kv, today) {
  const { keys } = await kv.list({ prefix: dayKey("") });
  const listed = keys.map(({ name }) => name.slice(dayKey("").length));
  return [...new Set([...daysBack(today, KEEP_DAYS), ...listed])].sort().reverse();
}

// Every report KV still has, newest day first, each with its day.
export async function recentReports(kv, today) {
  const days = await daysHeld(kv, today);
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
