// The watcher's logic, apart from Cloudflare's own classes so plain Node can test it.

export const DOWN_AFTER = 180_000; // silence that counts as down: three missed beats
export const RECHECK = 120_000; // how often a silent Pi is looked at again
export const LEAVE = 600_000; // a planned restart may take this long

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const b64url = (data) => btoa(typeof data === "string" ? data : String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The push channel's name, worked out from the shared key exactly like notifyd.topic(). */
export const topic = async (key) => "h" + (await sha("topic:" + key)).slice(0, 40);

/** Compares hashes, so the time it takes says nothing about the key. */
export async function allowed(header, key) {
  const given = /^Bearer (.+)$/.exec(header ?? "")?.[1];
  return !!key && !!given && (await sha(given)) === (await sha(key));
}

/** Signs in to Google with the service account and returns a short-lived token. */
async function googleToken(account, fetcher, now) {
  const iat = Math.floor(now / 1000);
  const claim = `${b64url('{"alg":"RS256","typ":"JWT"}')}.${b64url(JSON.stringify({ iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: account.token_uri, iat, exp: iat + 3600 }))}`;
  const der = Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(claim));
  const r = await fetcher(account.token_uri, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${claim}.${b64url(sig)}` });
  if (!r.ok) throw new Error(`Google sign-in: ${r.status}`);
  return (await r.json()).access_token;
}

/** Sends one data message to the phones. `data` is {blob} (sealed by the Pi) or {kind, at} (the watcher's own). */
export async function push(env, data, urgent, fetcher = fetch, now = Date.now()) {
  const account = JSON.parse(env.FCM_ACCOUNT);
  const r = await fetcher(`${env.FCM_BASE ?? "https://fcm.googleapis.com"}/v1/projects/${account.project_id}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${await googleToken(account, fetcher, now)}`, "content-type": "application/json" },
    body: JSON.stringify({ message: { topic: await topic(env.WATCH_KEY), data, android: { priority: urgent ? "HIGH" : "NORMAL", ttl: "86400s" } } }),
  });
  if (!r.ok) throw new Error(`Push: ${r.status}`);
}

/** Silent, but does its public address still reach the Pi? The tunnel program answers there even when everything behind it
 *  is stuck. Cloudflare's own 52x/530 pages mean no tunnel: the Pi is off or has no internet. */
export async function probe(env, fetcher = fetch) {
  try {
    const r = await fetcher(env.PROBE_URL, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
    return r.status === 530 || (r.status >= 520 && r.status <= 523) ? "offline" : "hung";
  } catch (e) {
    return e?.name === "TimeoutError" || e?.name === "AbortError" ? "hung" : "offline";
  }
}

/** A beat arrived: the Pi is there. Answers what the watcher thought until now. state: up, reboot or shutdown. */
export async function beat(store, { state, muted }, now) {
  const s = (await store.get("s")) ?? { status: "up", last: now };
  await store.put("s", { status: state === "shutdown" ? "shutdown" : "up", last: now, muted: !!muted, told: [] });
  if (state === "shutdown") await store.deleteAlarm(); // it said goodbye: silence is expected until it beats again
  else await store.setAlarm(now + (state === "reboot" ? LEAVE : DOWN_AFTER));
  return { now, was: s.status, downS: s.status === "up" ? 0 : Math.round((now - s.last) / 1000) };
}

/** The alarm set by the last beat went off: no beat since. Each kind is sent once per outage. */
export async function silent(store, look, send, now) {
  const s = await store.get("s");
  if (!s || s.status === "shutdown") return;
  const status = await look();
  if (!s.told.includes(status)) {
    try {
      if (!s.muted) await send({ kind: status, at: String(Math.floor(s.last / 1000)) });
      s.told.push(status);
    } catch (e) {
      console.log(String(e)); // try again at the next look
    }
  }
  // a beat may have come in while looking: it already reset everything, so leave that alone
  if ((await store.get("s")).last !== s.last) return;
  await store.put("s", { ...s, status });
  await store.setAlarm(now + RECHECK);
}
