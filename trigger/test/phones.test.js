import assert from "node:assert/strict";
import { test } from "node:test";

import worker from "../src/index.js";
import { sha256 } from "../src/http.js";
import { answerDelete } from "../src/deleting.js";
import { answerPhones } from "../src/phones.js";
import { answerSessions } from "../src/sessions.js";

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
  async list({ prefix }) {
    return { keys: [...this.values.keys()].filter((key) => key.startsWith(prefix)).map((name) => ({ name })) };
  }
}

const SITE = "https://daplein.github.io";
const NOW = new Date("2026-11-29T12:00:00Z");
const TOKEN = "admin-secret";

async function env() {
  const kv = new FakeKv();
  const id = await sha256("a".repeat(64));
  await kv.put("phones", JSON.stringify({ [id]: { name: "niall", status: "waiting", first: "2026-11-28T09:00Z" } }));
  await kv.put("sessions:2026-11-28", JSON.stringify([{ id: "r1", who: "niall", spot: "brittas", rating: 3, phone: id }, { id: "r2", who: "dave", rating: 4, phone: "other" }]));
  return { e: { OBS: kv, ALLOWED_ORIGINS: SITE, ADMIN_TOKEN: TOKEN }, id };
}

function request(path, { method = "GET", token = TOKEN, body } = {}) {
  const headers = { Origin: SITE, ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  return new Request(`https://worker.test${path}`, { method, headers, body: body && JSON.stringify(body) });
}

test("fr_18_5 GET /phones lists phones with when they first wrote and their reports", async () => {
  const { e, id } = await env();
  const response = await answerPhones(request("/phones"), e, NOW);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), SITE);
  const answer = await response.json();
  assert.deepEqual(answer.phones, [{ id, name: "niall", status: "waiting", first: "2026-11-28T09:00Z", reports: [{ day: "2026-11-28", id: "r1", who: "niall", spot: "brittas", rating: 3 }] }]);
});

test("fr_18_5 POST /phones/<id> approves or blocks, and back", async () => {
  const { e, id } = await env();
  for (const status of ["approved", "blocked", "approved"]) {
    const response = await answerPhones(request(`/phones/${id}`, { method: "POST", body: { status } }), e, NOW);
    assert.deepEqual(await response.json(), { id, status });
    assert.equal((await e.OBS.get("phones", "json"))[id].status, status);
  }
});

test("fr_18_5 without the admin token: 401, and nothing changes", async () => {
  const { e, id } = await env();
  for (const token of [null, "guess"]) {
    assert.equal((await answerPhones(request("/phones", { token }), e, NOW)).status, 401);
    const post = request(`/phones/${id}`, { method: "POST", token, body: { status: "approved" } });
    assert.equal((await answerPhones(post, e, NOW)).status, 401);
  }
  assert.equal((await e.OBS.get("phones", "json"))[id].status, "waiting");
});

test("fr_18_5 no ADMIN_TOKEN set means no admin at all", async () => {
  const { e } = await env();
  const response = await answerPhones(request("/phones", { token: "undefined" }), { ...e, ADMIN_TOKEN: undefined }, NOW);
  assert.equal(response.status, 401);
});

test("fr_18_5 bad status, unknown phone and wrong method", async () => {
  const { e, id } = await env();
  assert.equal((await answerPhones(request(`/phones/${id}`, { method: "POST", body: { status: "vip" } }), e, NOW)).status, 400);
  assert.equal((await answerPhones(request("/phones/nope", { method: "POST", body: { status: "approved" } }), e, NOW)).status, 404);
  assert.equal((await answerPhones(request("/phones", { method: "POST", body: {} }), e, NOW)).status, 405);
});

test("fr_18_5 the preflight lets the approve page send its token", async () => {
  const { e } = await env();
  const response = await answerPhones(new Request("https://worker.test/phones", { method: "OPTIONS", headers: { Origin: SITE } }), e, NOW);
  assert.equal(response.status, 204);
  assert.match(response.headers.get("Access-Control-Allow-Headers"), /Authorization/);
});

test("fr_18_5 the Worker routes /phones", async () => {
  const { e } = await env();
  const response = await worker.fetch(request("/phones"), e);
  assert.equal(response.status, 200);
});

test("fr_21_5 GET /phones also lists every report KV has, with its phone's status", async () => {
  const { e } = await env();
  await e.OBS.put("sessions:2026-11-29", JSON.stringify([{ id: "old", who: "dave", rating: 2 }]));
  const { reports } = await (await answerPhones(request("/phones"), e, NOW)).json();
  assert.deepEqual(reports.map((r) => [r.day, r.id, r.status, r.phone]), [
    ["2026-11-29", "old", "approved", undefined],
    ["2026-11-28", "r1", "waiting", undefined],
    ["2026-11-28", "r2", "waiting", undefined],
  ]);
});

const OLD = "2026-10-20"; // 40 days before NOW
const FOURTEEN_DAYS = 14 * 24 * 3600;
const decide = (e, id, status) => answerPhones(request(`/phones/${id}`, { method: "POST", body: { status } }), e, NOW);
const publicDay = async (e, day, now = NOW) => (await answerSessions(new Request(`https://worker.test/sessions?day=${day}`), e, now)).json();

async function oldReport(reports) {
  const { e, id } = await env();
  await e.OBS.put(`sessions:${OLD}`, JSON.stringify(reports(id)), {});
  return { e, id };
}

test("fr_29_3 a waiting report is listed however old it is", async () => {
  const { e } = await oldReport((id) => [{ id: "old", who: "niall", wing: 4, phone: id }]);
  const { phones, reports } = await (await answerPhones(request("/phones"), e, NOW)).json();
  assert.deepEqual(phones[0].reports.map((r) => [r.day, r.id]), [["2026-11-28", "r1"], [OLD, "old"]]);
  assert.equal(reports.at(-1).id, "old");
});

test("fr_29_1 fr_29_2 approving an old report publishes it, starts its 14 days and names its day", async () => {
  const { e, id } = await oldReport((id) => [{ id: "old", who: "niall", phone: id }]);
  assert.deepEqual((await publicDay(e, OLD)).sessions, []);
  await decide(e, id, "approved");
  assert.equal(e.OBS.options.get(`sessions:${OLD}`).expirationTtl, FOURTEEN_DAYS);
  assert.deepEqual((await publicDay(e, OLD)).sessions, [{ id: "old", who: "niall" }]);
  assert.deepEqual((await publicDay(e, "2026-11-29")).late, [OLD, "2026-11-28"]);
  assert.deepEqual((await publicDay(e, "2026-12-14", new Date("2026-12-14T12:00:00Z"))).late, []); // forgotten after 14 days
});

test("fr_29_1 a blocked phone's reports expire and never show", async () => {
  const { e, id } = await oldReport((id) => [{ id: "old", who: "niall", phone: id }]);
  await decide(e, id, "blocked");
  assert.equal(e.OBS.options.get(`sessions:${OLD}`).expirationTtl, FOURTEEN_DAYS);
  assert.deepEqual(await publicDay(e, OLD), { day: OLD, sessions: [], deleted: [], late: [], waiting: 0 });
});

test("fr_29_1 a day stays while another phone on it still waits", async () => {
  const { e, id } = await oldReport((id) => [{ id: "old", phone: id }, { id: "theirs", phone: "another" }]);
  await decide(e, id, "approved");
  assert.equal(e.OBS.options.get(`sessions:${OLD}`).expirationTtl, undefined);
});

test("fr_29_2 David deleting an old report names its day, so git drops it too", async () => {
  const { e } = await oldReport((id) => [{ id: "old", phone: id }]);
  const response = await answerDelete(request(`/sessions/old?day=${OLD}`, { method: "DELETE" }), e, NOW);
  assert.equal(response.status, 200);
  const answer = await publicDay(e, OLD);
  assert.deepEqual([answer.deleted, answer.late], [["old"], [OLD]]);
});
