import assert from "node:assert/strict";
import { test } from "node:test";

import worker from "../src/index.js";
import { answerDelete } from "../src/deleting.js";
import { sha256 } from "../src/http.js";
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
}

const SITE = "https://daplein.github.io";
const NOW = new Date("2026-11-29T12:00:00Z");
const KEY = "a".repeat(64);
const OTHER_KEY = "b".repeat(64);
const TOKEN = "admin-secret";
const turnstile = async (url, init) => Response.json({ success: init.body.get("response") === "good" });

async function env() {
  const kv = new FakeKv();
  const mine = await sha256(KEY), theirs = await sha256(OTHER_KEY);
  await kv.put("phones", JSON.stringify({ [mine]: { name: "dave", status: "approved" }, [theirs]: { name: "niall", status: "approved" } }));
  await kv.put("sessions:2026-11-29", JSON.stringify([{ id: "mine", who: "dave", phone: mine }, { id: "theirs", who: "niall", phone: theirs }]));
  await kv.put("sessions:2026-11-20", JSON.stringify([{ id: "old", who: "dave", phone: mine }]));
  return { OBS: kv, ALLOWED_ORIGINS: SITE, SESSIONS_OPEN: "true", TURNSTILE_SECRET: "secret", ADMIN_TOKEN: TOKEN };
}

function del(id, day, { key = KEY, token, bot = "good" } = {}) {
  const headers = { Origin: SITE, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const body = token ? undefined : JSON.stringify({ key, turnstile: bot });
  return answerDelete(new Request(`https://worker.test/sessions/${id}?day=${day}`, { method: "DELETE", headers, body }), env.current, NOW, turnstile);
}
const ids = async (e, day) => ((await e.OBS.get(`sessions:${day}`, "json")) ?? []).map((r) => r.id);

test("fr_21_4 a phone deletes its own report, and the id is kept 14 days", async () => {
  const e = (env.current = await env());
  const response = await del("mine", "2026-11-29");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), SITE);
  assert.deepEqual(await ids(e, "2026-11-29"), ["theirs"]);
  assert.deepEqual(await e.OBS.get("deleted:2026-11-29", "json"), ["mine"]);
  assert.equal(e.OBS.options.get("deleted:2026-11-29").expirationTtl, 14 * 24 * 3600);
});

test("fr_21_4 another phone's report: 403", async () => {
  const e = (env.current = await env());
  assert.equal((await del("theirs", "2026-11-29")).status, 403);
  assert.deepEqual(await ids(e, "2026-11-29"), ["mine", "theirs"]);
});

test("fr_21_4 a report older than 7 days: 403 for the phone", async () => {
  const e = (env.current = await env());
  const response = await del("old", "2026-11-20");
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /7 days/);
  assert.deepEqual(await ids(e, "2026-11-20"), ["old"]);
});

test("fr_21_4 unknown id 404, bad day 400, no bot check 403", async () => {
  env.current = await env();
  assert.equal((await del("nope", "2026-11-29")).status, 404);
  assert.equal((await del("nope", "2026-11-29", { token: TOKEN })).status, 404);
  assert.equal((await del("mine", "today")).status, 400);
  assert.equal((await del("mine", "2026-11-29", { bot: "bad" })).status, 403);
});

test("fr_21_5 the admin token deletes any report KV has, older ones too", async () => {
  const e = (env.current = await env());
  assert.equal((await del("theirs", "2026-11-29", { token: TOKEN })).status, 200);
  assert.equal((await del("old", "2026-11-20", { token: TOKEN })).status, 200);
  assert.deepEqual(await ids(e, "2026-11-29"), ["mine"]);
  assert.deepEqual(await ids(e, "2026-11-20"), []);
});

test("fr_21_5 a wrong admin token: 401", async () => {
  const e = (env.current = await env());
  assert.equal((await del("theirs", "2026-11-29", { token: "guess" })).status, 401);
  assert.deepEqual(await ids(e, "2026-11-29"), ["mine", "theirs"]);
});

test("fr_21_6 GET /sessions returns the deleted ids", async () => {
  const e = (env.current = await env());
  await del("mine", "2026-11-29");
  const answer = await (await answerSessions(new Request("https://worker.test/sessions?day=2026-11-29"), e, NOW)).json();
  assert.deepEqual(answer.deleted, ["mine"]);
  assert.deepEqual(answer.sessions.map((r) => r.id), ["theirs"]);
});

test("fr_21_4 the preflight allows DELETE with the admin token header", async () => {
  env.current = await env();
  const preflight = new Request("https://worker.test/sessions/mine", { method: "OPTIONS", headers: { Origin: SITE } });
  const response = await answerDelete(preflight, env.current, NOW);
  assert.equal(response.status, 204);
  assert.match(response.headers.get("Access-Control-Allow-Methods"), /DELETE/);
  assert.match(response.headers.get("Access-Control-Allow-Headers"), /Authorization/);
});

test("fr_21_4 the Worker routes /sessions/<id>", async () => {
  const e = await env();
  const response = await worker.fetch(new Request("https://worker.test/sessions/mine?day=2026-11-29", { method: "GET" }), e);
  assert.equal(response.status, 405);
});
