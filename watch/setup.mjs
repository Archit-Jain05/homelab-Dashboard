// Sets up phone notifications once (safe to run again):   node watch/setup.mjs <pi ssh host> https://apps.<domain>
// The address is one of the Pi's public pages with no login in front (the apps page): the watcher looks at it when the Pi goes quiet.
// Needs two files from the Firebase console in your Downloads folder: google-services.json and the service account's private key.
// Puts the watcher on your Cloudflare account, hands it its keys, and gives the Pi the matching one. Never prints a key.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [host, address] = process.argv.slice(2);
const stop = (why) => (console.error(`\n${why}`), process.exit(1));
if (!host || !/^https:\/\/[\w.-]+$/.test(address ?? "")) stop("Use: node watch/setup.mjs <pi ssh host> https://apps.<your domain>");

const folder = join(homedir(), "Downloads");
const found = readdirSync(folder).filter((f) => f.endsWith(".json")).map((f) => join(folder, f)).filter((f) => statSync(f).size < 20_000).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  .map((path) => { try { return { path, json: JSON.parse(readFileSync(path, "utf8")) }; } catch { return null; } }).filter(Boolean);
const account = found.find((f) => f.json.type === "service_account" && f.json.private_key)?.json;
const app = found.find((f) => f.json.client?.some((c) => c.client_info?.android_client_info?.package_name === "in.architjain.homelab"));
if (!app) stop(`No google-services.json for in.architjain.homelab in ${folder}. Firebase console, Project settings, Your apps.`);
if (!account) stop(`No service account key in ${folder}. Firebase console, Project settings, Service accounts, Generate new private key.`);
if (app.json.project_info.project_id !== account.project_id) stop("The two files belong to different Firebase projects.");
copyFileSync(app.path, join(here, "../mobile/android/app/google-services.json"));
console.log("Firebase files: fine");

const wrangler = (args, opts = {}) => spawnSync(process.execPath, [join(here, "node_modules/wrangler/bin/wrangler.js"), ...args], { cwd: here, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], ...opts });
if (/not authenticated|not logged in/i.test((({ stdout, stderr }) => stdout + stderr)(wrangler(["whoami"])))) {
  console.log("Cloudflare: your browser opens, choose Allow there");
  if (wrangler(["login"], { stdio: "inherit" }).status) stop("Cloudflare sign-in did not finish.");
}
const put = wrangler(["deploy"]);
const url = put.stdout?.match(/https:\/\/homelab-watch\.[\w.-]+\.workers\.dev/)?.[0];
if (put.status || !url) stop(`The watcher could not be put on Cloudflare:\n${(put.stderr || put.stdout).slice(-1500)}`);
const key = randomBytes(32).toString("hex");
const secrets = { WATCH_KEY: key, PROBE_URL: `${address}/`, FCM_ACCOUNT: JSON.stringify({ project_id: account.project_id, client_email: account.client_email, token_uri: account.token_uri, private_key: account.private_key }) };
if (wrangler(["secret", "bulk"], { input: JSON.stringify(secrets) }).status) stop("The watcher's keys could not be saved on Cloudflare.");
console.log("Cloudflare: the watcher is in place");

// a real push through Google, to a channel nobody listens on yet
let ok = false;
for (let i = 0; i < 8 && !ok; i++) {
  await new Promise((r) => setTimeout(r, 4000)); // new secrets take a few seconds to reach the watcher
  ok = await fetch(`${url}/push`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: '{"blob":"setup"}' }).then((r) => r.ok, () => false);
}
if (!ok) stop("The watcher is there, but Google refused its push. Check that the Firebase Cloud Messaging API (V1) is enabled in Project settings, Cloud Messaging.");
console.log("Google: accepted a push");

const sent = spawnSync("ssh", [host, "umask 077; mkdir -p ~/.config/homelab-dash && cat > ~/.config/homelab-dash/notify.env"], { input: `WATCH_URL=${url}\nWATCH_KEY=${key}\n`, stdio: ["pipe", "inherit", "inherit"] });
if (sent.status) stop("The Pi could not be reached, so it has no key yet. Run this again when it is.");
console.log("The Pi: has its key\n\nDone. You can now delete the service account file from Downloads.");
