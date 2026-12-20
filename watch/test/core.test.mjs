import assert from "node:assert/strict";
import { generateKeyPairSync, createVerify } from "node:crypto";
import test from "node:test";
import { allowed, beat, DOWN_AFTER, LEAVE, probe, push, RECHECK, silent, topic } from "../src/core.js";

const T = 1_800_000_000_000;
const store = () => {
  const m = new Map();
  return { alarm: null, get: async (k) => structuredClone(m.get(k)), put: async (k, v) => void m.set(k, structuredClone(v)), async setAlarm(t) { this.alarm = t; }, async deleteAlarm() { this.alarm = null; } };
};

test("a Pi that goes silent is reported once, and its next beat says for how long", async () => {
  const s = store(), sent = [], send = async (d) => void sent.push(d);
  assert.deepEqual(await beat(s, { state: "up" }, T), { now: T, was: "up", downS: 0 });
  assert.equal(s.alarm, T + DOWN_AFTER);
  for (let i = 0; i < 5; i++) await silent(s, async () => "offline", send, s.alarm);
  assert.deepEqual(sent, [{ kind: "offline", at: String(T / 1000) }]);
  assert.equal(s.alarm, T + DOWN_AFTER + 5 * RECHECK);
  assert.deepEqual(await beat(s, { state: "up" }, T + 1_200_000), { now: T + 1_200_000, was: "offline", downS: 1200 });
  await silent(s, async () => "offline", send, s.alarm); // a new outage is told again
  assert.equal(sent.length, 2);
});

test("hung first, then off: one of each, however often it changes its mind", async () => {
  const s = store(), sent = [];
  await beat(s, { state: "up" }, T);
  for (const k of ["hung", "offline", "hung", "offline"]) await silent(s, async () => k, async (d) => void sent.push(d.kind), T);
  assert.deepEqual(sent, ["hung", "offline"]);
});

test("a push that fails is tried again at the next look", async () => {
  const s = store();
  let tries = 0;
  await beat(s, { state: "up" }, T);
  for (let i = 0; i < 4; i++) await silent(s, async () => "offline", async () => { if (++tries < 3) throw new Error("down"); }, T);
  assert.equal(tries, 3);
});

test("muted, shut down and restarting are not outages", async () => {
  const s = store(), sent = [], send = async (d) => void sent.push(d);
  await beat(s, { state: "up", muted: true }, T);
  await silent(s, async () => "offline", send, T);
  await beat(s, { state: "shutdown" }, T);
  assert.equal(s.alarm, null);
  await silent(s, async () => "offline", send, T);
  assert.equal((await beat(s, { state: "reboot" }, T + 9000)).was, "shutdown");
  assert.equal(s.alarm, T + 9000 + LEAVE);
  assert.equal(sent.length, 0);
});

test("a beat that arrives during the look wins", async () => {
  const s = store();
  await beat(s, { state: "up" }, T);
  await silent(s, async () => (await beat(s, { state: "up" }, T + 200_000), "hung"), async () => {}, T + 180_000);
  assert.equal((await beat(s, { state: "up" }, T + 260_000)).was, "up");
});

test("tells a missing tunnel from a Pi that is stuck behind it", async () => {
  const look = (f) => probe({ PROBE_URL: "https://x.test" }, f);
  assert.equal(await look(async () => ({ status: 530 })), "offline");
  for (const status of [200, 307, 502, 504]) assert.equal(await look(async () => ({ status })), "hung");
  assert.equal(await look(async () => { throw Object.assign(new Error(), { name: "TimeoutError" }); }), "hung");
  assert.equal(await look(async () => { throw new Error("no route"); }), "offline");
});

test("the push is signed for Google and goes to the secret topic", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const account = { project_id: "p1", client_email: "a@b", token_uri: "https://g.test/token", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) };
  const calls = [];
  const fetcher = async (url, init) => (calls.push({ url, ...init }), { ok: true, json: async () => ({ access_token: "tok" }) });
  await push({ FCM_ACCOUNT: JSON.stringify(account), WATCH_KEY: "k".repeat(64) }, { blob: "x" }, true, fetcher, T);
  const [head, claim, sig] = new URLSearchParams(calls[0].body).get("assertion").split(".");
  assert.ok(createVerify("RSA-SHA256").update(`${head}.${claim}`).verify(publicKey, sig, "base64url"));
  assert.equal(JSON.parse(Buffer.from(claim, "base64url")).aud, account.token_uri);
  assert.equal(calls[1].url, "https://fcm.googleapis.com/v1/projects/p1/messages:send");
  const { message } = JSON.parse(calls[1].body);
  assert.deepEqual([message.topic, message.data, message.android.priority], [await topic("k".repeat(64)), { blob: "x" }, "HIGH"]);
  assert.match(message.topic, /^h[0-9a-f]{40}$/);
  await assert.rejects(push({ FCM_ACCOUNT: JSON.stringify(account), WATCH_KEY: "k" }, {}, false, async () => ({ ok: false, status: 401 }), T), /401/);
});

test("only the Pi's key is let in", async () => {
  assert.equal(await allowed("Bearer secret", "secret"), true);
  for (const h of [null, "", "secret", "Bearer ", "Bearer nope"]) assert.equal(await allowed(h, "secret"), false);
  assert.equal(await allowed("Bearer undefined", undefined), false);
});
