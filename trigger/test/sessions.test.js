import assert from "node:assert/strict";
import { test } from "node:test";

import { checkReport } from "../src/check.js";
import { sha256 } from "../src/http.js";
import { answerSessions } from "../src/sessions.js";
import { irishDay } from "../src/store.js";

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
const KEY = "a".repeat(64);
const OTHER_KEY = "b".repeat(64);
const env = (extra = {}) => ({ OBS: new FakeKv(), ALLOWED_ORIGINS: SITE, SESSIONS_OPEN: "true", TURNSTILE_SECRET: "secret", ...extra });
const report = (extra = {}) => ({ who: "dave", spot: "buckroney", day: "2026-11-29", rating: 0, key: KEY, turnstile: "good", ...extra });
const fields = (extra = {}) => {
  const { key: _, turnstile: __, ...rest } = report(extra);
  return rest;
};

// Turnstile's siteverify, faked: the token "good" passes (FR-18.6).
const verified = [];
async function turnstile(url, init) {
  verified.push({ url, secret: init.body.get("secret"), token: init.body.get("response") });
  return Response.json({ success: init.body.get("response") === "good" });
}
const send = (body, e, origin) => answerSessions(post(body, origin), e, NOW, turnstile);

// Puts the phone with this key on the list with a status, as the approve page would.
async function setPhone(e, key, status) {
  const phones = (await e.OBS.get("phones", "json")) ?? {};
  phones[await sha256(key)] = { name: "dave", status, first: "2026-11-29T09:00Z" };
  await e.OBS.put("phones", JSON.stringify(phones));
}
async function approved(extra = {}) {
  const e = env(extra);
  await setPhone(e, KEY, "approved");
  return e;
}

function post(body, origin = SITE) {
  return new Request("https://worker.test/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });
}

const get = (day) => new Request(`https://worker.test/sessions?day=${day}`);

test("fr_14_4 a report needs only the spot, day and rating", () => {
  const { report: stored } = checkReport(fields(), "2026-11-29");
  assert.deepEqual(stored, { who: "dave", spot: "buckroney", start: null, end: null, rating: 0, wind_check: false, readings: [], meter: null, wing: null, note: "" });
});

test("fr_14_4 other spots keep their place name", () => {
  const { report: stored } = checkReport(report({ spot: "other", place: " Kilcoole " }), "2026-11-29");
  assert.equal(stored.place, "Kilcoole");
});

const bad = [
  ["fr_18_2 name with a symbol", { who: "dave!" }, "Name"],
  ["fr_18_2 name too long", { who: "x".repeat(21) }, "Name"],
  ["fr_18_2 name of only spaces", { who: "   " }, "Name"],
  ["fr_14_7 unknown spot", { spot: "bray" }, "spot"],
  ["fr_14_7 other without a place", { spot: "other" }, "spot"],
  ["fr_14_7 other with a long place", { spot: "other", place: "x".repeat(41) }, "spot"],
  ["fr_14_7 day in the future", { day: "2026-11-30" }, "Day"],
  ["fr_14_7 day more than 7 days back", { day: "2026-11-21" }, "Day"],
  ["fr_14_7 rating 6", { rating: 6 }, "How was it"],
  ["fr_19_5 no rating, no wind check and no start", { rating: undefined }, "How was it"],
  ["fr_19_5 a wind check without readings", { rating: null, wind_check: true }, "How was it"],
  ["fr_19_5 a wind check with a rating", { rating: 3, wind_check: true, readings: [{ time: "2026-11-29T10:00Z", wind: 5 }], meter: "Kestrel" }, "How was it"],
  ["fr_19_6 eleven readings", { readings: Array(11).fill({ time: "2026-11-29T10:00Z", wind: 5 }), meter: "x" }, "Readings"],
  ["fr_19_6 wind over 80", { readings: [{ time: "2026-11-29T10:00Z", wind: 81 }], meter: "x" }, "Readings"],
  ["fr_19_6 gust below the wind", { readings: [{ time: "2026-11-29T10:00Z", wind: 10, gust: 8 }], meter: "x" }, "Readings"],
  ["fr_19_6 a direction off the compass", { readings: [{ time: "2026-11-29T10:00Z", wind: 10, direction: "SWW" }], meter: "x" }, "Readings"],
  ["fr_19_6 a reading in Irish time", { readings: [{ time: "2026-11-29T10:00", wind: 10 }], meter: "x" }, "Readings"],
  ["fr_19_7 readings without a meter", { readings: [{ time: "2026-11-29T10:00Z", wind: 10 }] }, "measured"],
  ["fr_19_7 a meter name over 40 characters", { readings: [{ time: "2026-11-29T10:00Z", wind: 10 }], meter: "x".repeat(41) }, "measured"],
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

test("fr_19_5 fr_19_6 fr_19_7 a wind check keeps its readings in time order", () => {
  const readings = [{ time: "2026-11-29T10:40Z", wind: 3, gust: 7 }, { time: "2026-11-29T10:00Z", wind: 5, gust: 10, direction: "SW" }];
  const { report: stored } = checkReport(report({ rating: null, wind_check: true, readings, meter: " Kestrel 2000 " }), "2026-11-29");
  assert.equal(stored.rating, null);
  assert.equal(stored.wind_check, true);
  assert.equal(stored.meter, "Kestrel 2000");
  assert.deepEqual(stored.readings, [
    { time: "2026-11-29T10:00Z", wind: 5, gust: 10, direction: "SW" },
    { time: "2026-11-29T10:40Z", wind: 3, gust: 7, direction: null },
  ]);
});

test("fr_19_1 a session from Going out has a start and no end or rating yet", () => {
  const { report: stored } = checkReport(report({ rating: null, start: "2026-11-29T10:00Z" }), "2026-11-29");
  assert.deepEqual([stored.start, stored.end, stored.rating], ["2026-11-29T10:00Z", null, null]);
});

test("fr_19_7 any report can carry readings, an estimate too", () => {
  const { report: stored } = checkReport(report({ rating: 2, readings: [{ time: "2026-11-29T10:00Z", wind: 12 }], meter: "estimate" }), "2026-11-29");
  assert.equal(stored.meter, "estimate");
});

test("fr_18_2 names can be in any language, with spaces and apostrophes", () => {
  for (const who of ["Siobhán Ó Briain", "Niall O'Neill", "Zoë_2", "Łukasz-K"]) {
    assert.equal(checkReport(report({ who }), "2026-11-29").report?.who, who, who);
  }
  assert.equal(checkReport(report({ who: " dave " }), "2026-11-29").report.who, "dave");
});

test("fr_14_7 a day 7 days back is still fine", () => {
  assert.ok(checkReport(report({ day: "2026-11-22" }), "2026-11-29").report);
});


test("fr_14_8 stores the report under its day with the phone's hash, kept 14 days", async () => {
  const e = await approved();
  const response = await send(report({ note: "too light" }), e);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), SITE);
  const { id, phone } = await response.json();
  assert.equal(phone, "approved");
  const stored = await e.OBS.get("sessions:2026-11-29", "json");
  assert.deepEqual(stored, [{ id, who: "dave", spot: "buckroney", start: null, end: null, rating: 0, wind_check: false, readings: [], meter: null, wing: null, note: "too light", sent: "2026-11-29T12:00Z", phone: await sha256(KEY) }]);
  assert.equal(e.OBS.options.get("sessions:2026-11-29").expirationTtl, 14 * 24 * 3600);
});

test("fr_18_3 the phone key itself is never stored", async () => {
  const e = env();
  await send(report(), e);
  for (const value of e.OBS.values.values()) assert.ok(!value.includes(KEY));
});

test("fr_18_3 sending again with the id replaces the report", async () => {
  const e = await approved();
  const { id } = await (await send(report(), e)).json();
  const again = await (await send(report({ id, rating: 2 }), e)).json();
  assert.equal(again.id, id);
  const stored = await e.OBS.get("sessions:2026-11-29", "json");
  assert.deepEqual(stored.map((s) => [s.id, s.rating]), [[id, 2]]);
});

test("fr_18_3 another phone can't change a report: 403", async () => {
  const e = await approved();
  await setPhone(e, OTHER_KEY, "approved");
  const { id } = await (await send(report(), e)).json();
  const response = await send(report({ id, rating: 5, key: OTHER_KEY }), e);
  assert.equal(response.status, 403);
  assert.equal((await e.OBS.get("sessions:2026-11-29", "json"))[0].rating, 0);
});

test("fr_14_6 an unknown id makes a new report", async () => {
  const e = await approved();
  await send(report(), e);
  const { id } = await (await send(report({ id: "made-up" }), e)).json();
  assert.notEqual(id, "made-up");
  assert.equal((await e.OBS.get("sessions:2026-11-29", "json")).length, 2);
});

test("fr_18_3 a write without a good phone key gets a 400", async () => {
  for (const key of [undefined, "short", "A".repeat(64)]) {
    const response = await send(report({ key }), env());
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /phone key/);
  }
});

test("fr_18_4 a new phone's first write puts it on the list as waiting", async () => {
  const e = env();
  const answer = await (await send(report({ who: "niall" }), e)).json();
  assert.equal(answer.phone, "waiting");
  const phones = await e.OBS.get("phones", "json");
  assert.deepEqual(phones, { [await sha256(KEY)]: { name: "niall", status: "waiting", first: "2026-11-29T12:00Z" } });
});

test("fr_18_4 a known phone keeps its status and takes its latest name", async () => {
  const e = await approved();
  await send(report({ who: "Dave H" }), e);
  const phone = (await e.OBS.get("phones", "json"))[await sha256(KEY)];
  assert.deepEqual(phone, { name: "Dave H", status: "approved", first: "2026-11-29T09:00Z" });
});

test("fr_18_4 waiting phones' reports are stored but not shown", async () => {
  const e = env();
  await send(report(), e);
  assert.equal((await e.OBS.get("sessions:2026-11-29", "json")).length, 1);
  const answer = await (await answerSessions(get("2026-11-29"), e, NOW)).json();
  assert.deepEqual(answer.sessions, []);
  assert.equal(answer.waiting, 1);
});

test("fr_18_4 approving a phone shows its reports", async () => {
  const e = env();
  await send(report(), e);
  await setPhone(e, KEY, "approved");
  const answer = await (await answerSessions(get("2026-11-29"), e, NOW)).json();
  assert.equal(answer.sessions.length, 1);
  assert.equal(answer.waiting, 0);
});

test("fr_18_4 blocked phones get a 403 on every write", async () => {
  const e = env();
  await setPhone(e, KEY, "blocked");
  const response = await send(report(), e);
  assert.equal(response.status, 403);
  assert.equal(await e.OBS.get("sessions:2026-11-29"), null);
});

test("fr_18_6 a write without a good bot check token is refused, before anything else", async () => {
  verified.length = 0;
  for (const turnstileToken of [undefined, "bad"]) {
    const response = await send(report({ turnstile: turnstileToken, rating: 9, key: undefined }), env());
    assert.equal(response.status, 403);
    assert.match((await response.json()).error, /bot check/);
  }
  assert.deepEqual(verified, [{ url: "https://challenges.cloudflare.com/turnstile/v0/siteverify", secret: "secret", token: "bad" }]);
});

test("fr_18_6 no Turnstile secret means no writes", async () => {
  const response = await send(report(), env({ TURNSTILE_SECRET: undefined }));
  assert.equal(response.status, 403);
});

test("fr_18_6 Turnstile not answering counts as a failed check", async () => {
  const down = async () => { throw new Error("offline"); };
  const response = await answerSessions(post(report()), env(), NOW, down);
  assert.equal(response.status, 403);
});

test("fr_14_7 a bad report gets a 400 with the reason", async () => {
  const response = await send(report({ rating: 9 }), env());
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /How was it/);
});

test("fr_14_7 other sites can't post", async () => {
  const response = await send(report(), env(), "https://evil.example");
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});

test("fr_14_7 the preflight allows only the Pages site", async () => {
  const preflight = (origin) => new Request("https://worker.test/sessions", { method: "OPTIONS", headers: { Origin: origin } });
  assert.equal((await answerSessions(preflight(SITE), env(), NOW)).headers.get("Access-Control-Allow-Origin"), SITE);
  assert.equal((await answerSessions(preflight("https://evil.example"), env(), NOW)).headers.get("Access-Control-Allow-Origin"), null);
});

test("fr_14_7 SESSIONS_OPEN false refuses every report", async () => {
  const response = await send(report(), env({ SESSIONS_OPEN: "false" }));
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /closed/);
});

test("fr_18_7 more than 100 writes a day get a 429", async () => {
  const e = await approved();
  for (let i = 0; i < 100; i += 1) assert.equal((await send(report(), e)).status, 200);
  assert.equal((await send(report(), e)).status, 429);
});

test("fr_18_7 waiting phones get at most 20 of the day's writes", async () => {
  const e = env();
  await setPhone(e, OTHER_KEY, "approved");
  for (let i = 0; i < 20; i += 1) assert.equal((await send(report(), e)).status, 200);
  assert.equal((await send(report(), e)).status, 429);
  assert.equal((await send(report({ key: OTHER_KEY }), e)).status, 200);
});

test("fr_18_7 fr_19_3 GET returns approved reports only, without the phone, cached 1 minute", async () => {
  const e = await approved();
  await send(report(), e);
  await send(report({ key: OTHER_KEY, who: "stranger" }), e);
  const response = await answerSessions(get("2026-11-29"), e, NOW);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=60");
  const answer = await response.json();
  assert.equal(answer.day, "2026-11-29");
  assert.deepEqual(answer.sessions.map((s) => s.who), ["dave"]);
  assert.equal(answer.sessions[0].phone, undefined);
});

test("fr_18_7 reports from before slice 18 have no phone and stay public", async () => {
  const e = env();
  await e.OBS.put("sessions:2026-11-29", JSON.stringify([{ id: "old", who: "dave", spot: "buckroney", rating: 0 }]));
  const answer = await (await answerSessions(get("2026-11-29"), e, NOW)).json();
  assert.deepEqual(answer.sessions.map((s) => s.id), ["old"]);
});

test("fr_14_9 GET of an empty day and a bad day", async () => {
  assert.deepEqual(await (await answerSessions(get("2026-11-28"), env(), NOW)).json(), { day: "2026-11-28", sessions: [], deleted: [], late: [], waiting: 0 });
  assert.equal((await answerSessions(get("yesterday"), env(), NOW)).status, 400);
});

test("fr_14_7 the day is checked in Irish time", () => {
  assert.equal(irishDay(new Date("2026-06-30T23:30:00Z")), "2026-07-01");
  assert.equal(irishDay(new Date("2026-11-29T23:30:00Z")), "2026-11-29");
});

test("fr_29_1 a waiting phone's report has no expiry", async () => {
  const e = env();
  const { phone } = await (await send(report(), e)).json();
  assert.equal(phone, "waiting");
  assert.equal(e.OBS.options.get("sessions:2026-11-29").expirationTtl, undefined);
});
