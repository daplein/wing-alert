import assert from "node:assert/strict";
import { test } from "node:test";

import worker from "../src/index.js";
import { answerChange } from "../src/changing.js";
import { sha256 } from "../src/http.js";
import { answerSessions } from "../src/sessions.js";

class FakeKv {
  constructor() {
    this.values = new Map();
  }
  async get(key, type) {
    if (!this.values.has(key)) return null;
    const value = this.values.get(key);
    return type === "json" ? JSON.parse(value) : value;
  }
  async put(key, value) {
    this.values.set(key, value);
  }
}

const SITE = "https://daplein.github.io";
const OUT = new Date("2026-11-29T10:00:00Z");
const BACK = new Date("2026-11-29T11:30:00Z");
const KEY = "a".repeat(64);
const turnstile = async (url, init) => Response.json({ success: init.body.get("response") === "good" });
const base = { who: "dave", spot: "buckroney", day: "2026-11-29", key: KEY, turnstile: "good" };

async function env() {
  const kv = new FakeKv();
  await kv.put("phones", JSON.stringify({ [await sha256(KEY)]: { name: "dave", status: "approved" } }));
  return { OBS: kv, ALLOWED_ORIGINS: SITE, SESSIONS_OPEN: "true", TURNSTILE_SECRET: "secret" };
}
function request(method, path, body) {
  return new Request(`https://worker.test${path}`, { method, headers: { Origin: SITE, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
async function goOut(e) {
  const response = await answerSessions(request("POST", "/sessions", { ...base, start: "2026-11-29T10:00Z", rating: null }), e, OUT, turnstile);
  return (await response.json()).id;
}
const change = (e, id, body, now = BACK, day = "2026-11-29") => answerChange(request("PUT", `/sessions/${id}?day=${day}`, { ...base, ...body }), e, now, turnstile);
const stored = async (e) => (await e.OBS.get("sessions:2026-11-29", "json"))[0];

test("fr_19_1 Going out stores a report for today with a start and nothing else", async () => {
  const e = await env();
  await goOut(e);
  const report = await stored(e);
  assert.deepEqual([report.start, report.end, report.rating, report.sent], ["2026-11-29T10:00Z", null, null, "2026-11-29T10:00Z"]);
});

test("fr_19_2 Back in sets the end; the report keeps sent and gets changed", async () => {
  const e = await env();
  const id = await goOut(e);
  const response = await change(e, id, { start: "2026-11-29T10:00Z", end: "2026-11-29T11:30Z", rating: null });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), SITE);
  const report = await stored(e);
  assert.deepEqual([report.id, report.end, report.sent, report.changed], [id, "2026-11-29T11:30Z", "2026-11-29T10:00Z", "2026-11-29T11:30Z"]);
});

test("fr_19_2 rating can wait: rated later with readings and a note", async () => {
  const e = await env();
  const id = await goOut(e);
  const readings = [{ time: "2026-11-29T10:00Z", wind: 5, gust: 10, direction: "SW" }];
  await change(e, id, { start: "2026-11-29T10:00Z", end: "2026-11-29T10:45Z", rating: 0, readings, meter: "Kestrel 2000", note: "good swell" }, new Date("2026-12-02T09:00:00Z"));
  const report = await stored(e);
  assert.deepEqual([report.rating, report.meter, report.note, report.readings.length, report.changed], [0, "Kestrel 2000", "good swell", 1, "2026-12-02T09:00Z"]);
});

test("fr_19_2 another phone, an old report, a moved day or a bad change are refused", async () => {
  const e = await env();
  const id = await goOut(e);
  assert.equal((await change(e, id, { key: "b".repeat(64), rating: 2 })).status, 403);
  assert.equal((await change(e, id, { rating: 2 }, new Date("2026-12-07T09:00:00Z"))).status, 403);
  assert.equal((await change(e, id, { rating: 2, day: "2026-11-28" })).status, 400);
  assert.equal((await change(e, id, { rating: 9 })).status, 400);
  assert.equal((await change(e, "nope", { rating: 2 })).status, 404);
  assert.equal((await change(e, id, { rating: 2 }, BACK, "soon")).status, 400);
  assert.equal((await stored(e)).rating, null);
});

test("fr_19_2 the Worker routes PUT /sessions/<id>, and the preflight allows it", async () => {
  const e = await env();
  const id = await goOut(e);
  const put = request("PUT", `/sessions/${id}?day=2026-11-29`, { ...base, rating: 3, turnstile: undefined });
  assert.equal((await worker.fetch(put, e)).status, 403);
  const preflight = new Request(`https://worker.test/sessions/${id}`, { method: "OPTIONS", headers: { Origin: SITE } });
  assert.match((await worker.fetch(preflight, e)).headers.get("Access-Control-Allow-Methods"), /PUT/);
});
