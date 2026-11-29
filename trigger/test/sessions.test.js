import assert from "node:assert/strict";
import { test } from "node:test";

import { checkReport } from "../src/check.js";
import { answerSessions, irishDay } from "../src/sessions.js";

class FakeKv {
  constructor() {
    this.values = new Map();
    this.options = new Map();
  }
  async get(key, type) {
    if (!this.values.has(key)) return null;
    const value = this.values.get(key);
    return type === "json" ? JSON.parse(value) : value;
  }
  async put(key, value, options) {
    this.values.set(key, value);
    this.options.set(key, options);
  }
}

const SITE = "https://daplein.github.io";
const NOW = new Date("2026-11-29T12:00:00Z");
const env = (extra = {}) => ({ OBS: new FakeKv(), ALLOWED_ORIGINS: SITE, SESSIONS_OPEN: "true", ...extra });
const report = (extra = {}) => ({ who: "dave", spot: "buckroney", day: "2026-11-29", rating: 0, ...extra });

function post(body, origin = SITE) {
  return new Request("https://worker.test/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });
}

const get = (day) => new Request(`https://worker.test/sessions?day=${day}`);

test("fr_14_4 a report needs only the spot, day and rating", () => {
  const { report: stored } = checkReport(report(), "2026-11-29");
  assert.deepEqual(stored, { who: "dave", spot: "buckroney", start: null, end: null, rating: 0, wing: null, note: "" });
});

test("fr_14_4 other spots keep their place name", () => {
  const { report: stored } = checkReport(report({ spot: "other", place: " Kilcoole " }), "2026-11-29");
  assert.equal(stored.place, "Kilcoole");
});

const bad = [
  ["fr_14_1 nickname with a space", { who: "da ve" }, "Nickname"],
  ["fr_14_1 nickname too long", { who: "x".repeat(21) }, "Nickname"],
  ["fr_14_7 unknown spot", { spot: "bray" }, "spot"],
  ["fr_14_7 other without a place", { spot: "other" }, "spot"],
  ["fr_14_7 other with a long place", { spot: "other", place: "x".repeat(41) }, "spot"],
  ["fr_14_7 day in the future", { day: "2026-11-30" }, "Day"],
  ["fr_14_7 day more than 7 days back", { day: "2026-11-21" }, "Day"],
  ["fr_14_7 rating 6", { rating: 6 }, "Rating"],
  ["fr_14_7 rating missing", { rating: undefined }, "Rating"],
  ["fr_14_7 wing too big", { wing: 16 }, "Wing"],
  ["fr_14_7 times out of order", { start: "2026-11-29T11:00Z", end: "2026-11-29T10:00Z" }, "Times"],
  ["fr_14_7 local times", { start: "2026-11-29T10:00" }, "Times"],
  ["fr_14_7 note too long", { note: "x".repeat(1001) }, "Note"],
];
for (const [name, change, reason] of bad) {
  test(`${name} is refused`, () => {
    assert.match(checkReport(report(change), "2026-11-29").error, new RegExp(reason));
  });
}

test("fr_14_7 a day 7 days back is still fine", () => {
  assert.ok(checkReport(report({ day: "2026-11-22" }), "2026-11-29").report);
});

test("fr_14_8 stores the report under its day, kept 14 days", async () => {
  const e = env();
  const response = await answerSessions(post(report({ note: "too light" })), e, NOW);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), SITE);
  const { id } = await response.json();
  const stored = await e.OBS.get("sessions:2026-11-29", "json");
  assert.deepEqual(stored, [{ id, who: "dave", spot: "buckroney", start: null, end: null, rating: 0, wing: null, note: "too light", sent: "2026-11-29T12:00Z" }]);
  assert.equal(e.OBS.options.get("sessions:2026-11-29").expirationTtl, 14 * 24 * 3600);
});

test("fr_14_6 sending again with the id replaces the report", async () => {
  const e = env();
  const { id } = await (await answerSessions(post(report()), e, NOW)).json();
  const again = await (await answerSessions(post(report({ id, rating: 2 })), e, NOW)).json();
  assert.equal(again.id, id);
  const stored = await e.OBS.get("sessions:2026-11-29", "json");
  assert.deepEqual(stored.map((s) => [s.id, s.rating]), [[id, 2]]);
});

test("fr_14_6 an unknown id makes a new report", async () => {
  const e = env();
  await answerSessions(post(report()), e, NOW);
  const { id } = await (await answerSessions(post(report({ id: "made-up" })), e, NOW)).json();
  assert.notEqual(id, "made-up");
  assert.equal((await e.OBS.get("sessions:2026-11-29", "json")).length, 2);
});

test("fr_14_7 a bad report gets a 400 with the reason", async () => {
  const response = await answerSessions(post(report({ rating: 9 })), env(), NOW);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Rating/);
});

test("fr_14_7 other sites can't post", async () => {
  const response = await answerSessions(post(report(), "https://evil.example"), env(), NOW);
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});

test("fr_14_7 the preflight allows only the Pages site", async () => {
  const preflight = (origin) => new Request("https://worker.test/sessions", { method: "OPTIONS", headers: { Origin: origin } });
  assert.equal((await answerSessions(preflight(SITE), env(), NOW)).headers.get("Access-Control-Allow-Origin"), SITE);
  assert.equal((await answerSessions(preflight("https://evil.example"), env(), NOW)).headers.get("Access-Control-Allow-Origin"), null);
});

test("fr_14_7 SESSIONS_OPEN false refuses every report", async () => {
  const response = await answerSessions(post(report()), env({ SESSIONS_OPEN: "false" }), NOW);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /closed/);
});

test("fr_14_7 more than 50 reports a day get a 429", async () => {
  const e = env();
  for (let i = 0; i < 50; i += 1) assert.equal((await answerSessions(post(report()), e, NOW)).status, 200);
  assert.equal((await answerSessions(post(report()), e, NOW)).status, 429);
});

test("fr_14_9 GET returns a day's reports to anyone", async () => {
  const e = env();
  await answerSessions(post(report()), e, NOW);
  const response = await answerSessions(get("2026-11-29"), e, NOW);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=300");
  const answer = await response.json();
  assert.equal(answer.day, "2026-11-29");
  assert.equal(answer.sessions[0].who, "dave");
});

test("fr_14_9 GET of an empty day and a bad day", async () => {
  assert.deepEqual(await (await answerSessions(get("2026-11-28"), env(), NOW)).json(), { day: "2026-11-28", sessions: [] });
  assert.equal((await answerSessions(get("yesterday"), env(), NOW)).status, 400);
});

test("fr_14_7 the day is checked in Irish time", () => {
  assert.equal(irishDay(new Date("2026-06-30T23:30:00Z")), "2026-07-01");
  assert.equal(irishDay(new Date("2026-11-29T23:30:00Z")), "2026-11-29");
});
