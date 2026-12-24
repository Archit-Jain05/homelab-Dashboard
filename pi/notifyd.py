#!/usr/bin/env python3
"""homelab-dash notifier: turns what happens on the Pi into notifications in the Homelab phone app.

Every 30 seconds it reads the helper's snapshot, compares it with what it knew (detect(), no side effects) and writes each
event to its history (the dashboard shows it). Events go to the phones through a small outside watcher (watch/, a Cloudflare
Worker) that hands them to Google's push service. Their text is sealed here with a key only this Pi and the signed-in phones
have, so neither Cloudflare nor Google can read it. Once a minute it also tells the watcher "still here": when that stops, the
watcher itself sends "offline" or "not responding", which a server that is off or hung cannot do.

Runs unprivileged. Answers the web app on a unix socket, one JSON line each way like the helper. Needs python3-cryptography.
"""
import base64, grp, hashlib, json, os, secrets, signal, socket, socketserver, subprocess, threading, time, urllib.request

SOCKET = os.environ.get("NOTIFY_SOCKET", "/run/homelab-dash-notify/notify.sock")
HELPER = os.environ.get("HELPER_SOCKET", "/run/homelab-dash/helper.sock")
STATE_DIR = os.environ.get("STATE_DIRECTORY", "/var/lib/homelab-dash-notify")
WATCH_URL, WATCH_KEY = os.environ.get("WATCH_URL", "").rstrip("/"), os.environ.get("WATCH_KEY", "")
EVERY = 30                 # seconds between readings
KEEP, KEEP_S = 500, 60 * 86400   # the alert history; the Alerts list itself shows the last 14 days
RETRY_S = 86400            # an event that could not be sent for a day stays in the history only

TYPES = [  # id, name, what it covers; the app and the web show one switch for each
    ("server", "Server started or back", "After a restart, a power cut or an outage"),
    ("offline", "Server offline or not responding", "Noticed from outside, about 3 minutes after it goes silent"),
    ("apps", "Apps", "An app stops, turns unhealthy, keeps restarting or disappears, and when it's back"),
    ("disk", "Disk and power", "Disk errors, a nearly full disk, a weak power supply"),
    ("heat", "Heat and memory", "The Pi stays too hot (the fan may have stopped) or runs out of memory"),
    ("backup", "Backups", "Each night's result, and when a backup is missing"),
    ("heal", "Self-repair", "What the Pi fixed by itself, and what it could not"),
    ("claude", "Claude", "A daily hi that failed, or a session server that is down"),
    ("security", "Sign-ins", "Someone signs in to the dashboard, or too many wrong passwords"),
]
KINDS = {t[0] for t in TYPES}
# the Pi's older watchers leave only a name and a time (helper.alerts); where their alerts belong
SOURCES = {"Disk": "disk", "Restart": "apps", "App": "heal", "Immich": "heal", "Claude": "claude", "Thermal": "heat", "Nc": "apps"}
SERVICES = {"cloudflared": "The Cloudflare tunnel", "docker": "Docker", "ssh": "SSH", "smbd": "File sharing (Samba)"}


def span(s):
    m = max(1, round(s / 60))
    return f"{m} min" if m < 90 else f"{round(m / 60)} h" if m < 48 * 60 else f"{round(m / 1440)} days"


def event(kind, level, title, text="", tag=None, at=None):
    """level: bad, warn, ok or info. tag: a later event with the same tag replaces this one on the phone (down -> back)."""
    return {"id": secrets.token_hex(8), "type": kind, "level": level, "title": title, "text": text, "tag": tag or kind, "at": int(at or time.time())}


def detect(st, snap, now):
    """Compare a snapshot with the remembered state `st` (changed in place) and return the new events."""
    out, first = [], "boot" not in st
    open_ = st.setdefault("open", {})   # problems being watched: key -> {"n": readings in a row, "told": bool}

    def problem(key, wrong, need, kind, level, title, text, back, back_text=""):
        """Told once after `need` bad readings in a row, and once more when it is over."""
        p = open_.get(key)
        if wrong:
            p = open_.setdefault(key, {"n": 0, "told": False, "since": int(now)})
            p["n"] += 1
            if p["n"] >= need and not p["told"]:
                p["told"] = True
                out.append(event(kind, level, title, text, key, now))
        elif p:
            if p["told"]:
                out.append(event(kind, "ok", back, back_text or f"It was down for {span(now - p['since'])}." if kind == "apps" else back_text, key, now))
            del open_[key]

    # started: only a start seen while it is recent (not the first reading of a Pi that has been up for days)
    if st.get("boot") != snap.get("bootId"):
        if snap.get("uptimeS", 0) < 1800:
            why = {"reboot": "Restarted from the dashboard.", "shutdown": "It had been shut down from the dashboard."}.get(st.pop("leaving", None), "")
            out.append(event("server", "ok", "Server started", f"{why} {len(snap.get('apps') or [])} apps are coming up.".strip(), "server", now - snap.get("uptimeS", 0)))
        st["boot"] = snap.get("bootId")
        st["diskErrors"] = 0

    # apps. After a start they need a while: no alerts in the first 12 minutes
    apps, settled = snap.get("apps") or [], snap.get("uptimeS", 0) > 720
    problem("docker", not apps, 6, "apps", "bad", "Docker is not answering", "No app can be seen. They may all be down.", "Docker is answering again")
    if apps and settled:
        known, hand, here = st.setdefault("known", {}), set(st.get("hand", [])), {a["id"] for a in apps}
        for a in apps:
            known[a["id"]] = a["name"]
            if a["state"] == "running":
                hand.discard(a["id"])
            elif a.get("byHand"):
                hand.add(a["id"])
            parts = [c["name"] for c in a.get("containers") or [] if c["state"] != "running"]
            detail = f"Affected: {', '.join(parts[:4])}." if len(a.get("containers") or []) > 1 and parts else ""
            problem(f"app:{a['id']}", a["state"] != "running" and a["id"] not in hand, 5, "apps", "bad", f"{a['name']} is {'down' if a['state'] == 'stopped' else 'not healthy'}", detail, f"{a['name']} is running again")
        for i in [i for i in known if i not in here]:
            problem(f"app:{i}", True, 5, "apps", "bad", f"{known[i]} has disappeared", "Its containers no longer exist, so it can't restart by itself.", "")
            if open_[f"app:{i}"]["told"]:
                del known[i]   # told once; if it comes back it is simply an app again
                del open_[f"app:{i}"]
        st["hand"] = sorted(hand & here)

    for s in snap.get("services") or []:
        name = SERVICES.get(s["name"], s["name"])
        if s["name"] != "docker":   # "Docker is not answering" above covers it
            problem(f"svc:{s['name']}", settled and not s["active"], 5, "apps", "bad", f"{name} is down", "", f"{name} is running again")

    # heat and memory
    hot, temp = open_.get("hot", {}).get("told"), snap.get("tempC", 0)
    problem("hot", temp >= 70 or bool(hot and temp > 60), 10, "heat", "bad", "The Pi is overheating", f"{temp} °C for 5 minutes. The fan may have stopped.", "The Pi has cooled down", f"{temp} °C now.")
    problem("memory", snap.get("freeMb", 9999) < 200, 6, "heat", "warn", "Almost out of memory", f"Only {snap.get('freeMb')} MB is free.", "Memory is fine again", f"{snap.get('freeMb')} MB free.")

    # disk and power
    used = snap.get("diskUsedPct", 0)
    problem("disk:full", used >= 90, 2, "disk", "bad", "The disk is nearly full", f"{used}% used.", "The disk has room again", f"{used}% used.")
    errors = snap.get("diskErrors", 0)
    if errors > st.get("diskErrors", 0) and not first:
        out.append(event("disk", "bad", "Disk errors", f"{errors} since the last start. Check the disk's cable and back up what matters.", "disk:errors", now))
    st["diskErrors"] = errors
    issues = [i["text"] for i in snap.get("issues") or []]
    fresh = [i for i in issues if i not in st.get("issues", [])]
    if fresh:
        out.append(event("disk" if any(i["source"] == "disk" and i["text"] in fresh for i in snap["issues"]) else "apps", "bad", "The Pi's own checks found a problem", " ".join(f"{i[0].upper()}{i[1:]}." for i in fresh), "issues", now))
    elif st.get("issues") and not issues:
        out.append(event("disk", "ok", "The Pi's own checks are clear again", "", "issues", now))
    st["issues"] = issues

    # backup
    b = snap.get("backup") or {}
    if b.get("at") and not b.get("running"):
        if b["at"] != st.get("backupAt") and "backupAt" in st:
            out.append(event("backup", "info" if b["ok"] else "bad", "Backup finished" if b["ok"] else "Backup failed", "" if b["ok"] else "Open the dashboard and run it again.", "backup", b["at"]))
        st["backupAt"] = b["at"]
        problem("backup:late", now - b["at"] > 30 * 3600, 2, "backup", "bad", "No backup for over a day", f"The last one was {span(now - b['at'])} ago.", "Backups are running again")

    # self-repair
    h = snap.get("heal")
    if h:
        if h["at"] != st.get("healAt") and "healAt" in st and (h["actions"] or h["problems"]):
            left = h["problems"]
            out.append(event("heal", "bad" if left else "ok", "Self-repair needs you" if left else "The Pi repaired itself", " ".join(f"{x.rstrip('.')}." for x in (left or h["actions"])[:3]), "heal", h["at"]))
        st["healAt"] = h["at"]
    else:
        st.setdefault("healAt", 0)

    # Claude hi, one answer per account
    seen = st.setdefault("hi", {})
    for a in (snap.get("claudeHi") or {}).get("accounts") or []:
        n = str(a["number"])
        if a.get("lastAt") and a["lastAt"] != seen.get(n):
            if n in seen and a["lastOk"] is False:
                out.append(event("claude", "warn", f"Claude hi failed for account {n}", "Its 5-hour window has not started. The login may have expired.", f"hi:{n}", a["lastAt"]))
            seen[n] = a["lastAt"]

    # the older watchers
    stamps = snap.get("alerts") or []
    for a in sorted(stamps, key=lambda a: a["at"]):
        if a["at"] > st.get("alertsAt", now):
            kind = SOURCES.get(a["text"].split()[0], "heal")
            out.append(event(kind, "warn" if a["attention"] else "ok", a["text"], "", f"old:{a['text']}", a["at"]))
    st["alertsAt"] = max([a["at"] for a in stamps] + [st.get("alertsAt", int(now))])
    return out


def topic(key):
    """The push channel's name. Secret: it comes from the key this Pi shares with the watcher, which works it out the same way."""
    return "h" + hashlib.sha256(b"topic:" + key.encode()).hexdigest()[:40] if key else ""


def seal(key, ev):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    iv = secrets.token_bytes(12)
    return base64.b64encode(iv + AESGCM(key).encrypt(iv, json.dumps(ev, ensure_ascii=False).encode(), None)).decode()


def ask_helper(action):
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
        s.settimeout(45)
        s.connect(HELPER)
        s.sendall(json.dumps({"action": action}).encode() + b"\n")
        reply = json.loads(b"".join(iter(lambda: s.recv(65536), b"")))
    if not reply.get("ok"):
        raise RuntimeError(reply.get("error"))
    return reply["data"]


def post(path, body):
    req = urllib.request.Request(WATCH_URL + path, json.dumps(body).encode(), {"authorization": f"Bearer {WATCH_KEY}", "content-type": "application/json", "user-agent": "homelab-notify/1"})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read())


class Notifier:
    def __init__(self, folder=STATE_DIR, post=post, read=ask_helper, clock=time.time):
        self.path, self.post, self.read, self.clock = os.path.join(folder, "state.json"), post, read, clock
        self.lock, self.wake = threading.RLock(), threading.Event()
        try:
            with open(self.path) as f:
                self.data = json.load(f)
        except (OSError, ValueError):
            self.data = {}
        for k, v in (("key", base64.b64encode(secrets.token_bytes(32)).decode()), ("mute", []), ("events", []), ("queue", []), ("seen", {})):
            self.data.setdefault(k, v)
        self.saved, self.linked, self.misses, self.born, self.sending = None, False, 0, time.monotonic(), threading.Lock()

    unsaved = False   # the last save failed

    def clock_ok(self):
        """The Pi has no battery clock: it boots with an old date until the network sets it. Until the time is past the last one
        seen here (kept hourly), nothing is judged or sent; after 10 minutes without a network, go on anyway."""
        now = self.clock()
        if now < self.data.get("lastNow", 0):
            return time.monotonic() - self.born > 600
        if now - self.data.get("lastNow", 0) > 3600:
            self.data["lastNow"] = int(now)
        return True

    def save(self):
        with self.lock:
            text = json.dumps(self.data)
            if text == self.saved:
                return
            try:
                fd = os.open(self.path + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "w") as f:
                    f.write(text); f.flush(); os.fsync(f.fileno())   # a power cut must not lose the key the phones hold
                os.replace(self.path + ".tmp", self.path)
                self.saved, self.unsaved = text, False
            except OSError as e:   # go on from memory: this is when someone has to be told
                print(f"save: {e}", flush=True)
                if not self.unsaved:
                    self.unsaved = True
                    self.add(event("disk", "bad", "The Pi can't write to its disk", "It may have been unplugged or lost power. Apps will stop working.", "disk:write", self.clock()))

    def add(self, ev):
        with self.lock:
            oldest = self.clock() - KEEP_S
            self.data["events"] = [e for e in [ev] + self.data["events"] if e["at"] > oldest][:KEEP]
            if ev["type"] not in self.data["mute"]:
                self.data["queue"] = (self.data["queue"] + [ev])[-40:]
        self.wake.set()

    def look(self):
        """One reading of the Pi."""
        now = self.clock()
        try:
            snap = self.read("snapshot")
            if self.misses >= 8:
                self.add(event("offline", "ok", "Server is responding again", "", "server", now))
            self.misses = 0
        except Exception as e:
            print(f"no reading: {e}", flush=True)
            self.misses += 1
            if self.misses == 8:   # 4 minutes: the Pi is up (this runs) but stuck
                self.add(event("offline", "bad", "Server is not responding properly", "The Pi is on, but the dashboard's helper or Docker does not answer.", "server", now))
            return
        with self.lock:
            for ev in detect(self.data["seen"], snap, now):
                self.add(ev)
            self.save()

    def beat(self, state="up"):
        """Tell the watcher we are here. Its answer carries the real time and how long we were gone."""
        if not WATCH_URL:
            return
        r = self.post("/beat", {"state": state, "muted": "offline" in self.data["mute"]})
        self.linked = True
        if r.get("was") in ("offline", "hung") and state == "up":
            with self.lock:
                started = next((e for e in self.data["events"] if e["title"] == "Server started" and self.clock() - e["at"] < 1800), None)
                if started:
                    started["text"] = f"{started['text']} It had been unreachable for {span(r['downS'])}.".strip()
                    for q in self.data["queue"]:
                        if q["id"] == started["id"]:
                            q["text"] = started["text"]
                else:
                    self.add(event("server", "ok", "Server is back online", f"It was unreachable for {span(r['downS'])}. The Pi itself kept running.", "server", self.clock()))

    def send(self):
        """Push what is waiting, oldest first. Anything that fails stays for the next round."""
        if WATCH_URL:
            with self.sending:   # the loop and "send a test" must not send the same one twice
                self._send()

    def _send(self):
        while True:
            with self.lock:
                self.data["queue"] = [e for e in self.data["queue"] if self.clock() - e["at"] < RETRY_S]
                if not self.data["queue"]:
                    return
                ev = dict(self.data["queue"][0])
            self.post("/push", {"blob": seal(base64.b64decode(self.data["key"]), ev), "urgent": ev["level"] in ("bad", "warn")})
            with self.lock:
                self.data["queue"] = [e for e in self.data["queue"] if e["id"] != ev["id"]]

    def handle(self, action, target=None):
        with self.lock:
            if action == "events":   # cleared: the time Alerts was last cleared; older events show only in its history
                return {"events": self.data["events"], "cleared": self.data.get("cleared", 0)}
            if action == "clear":
                self.data["cleared"] = int(self.clock())
                self.save()
                return {}
            if action == "info":   # for a signed-in phone or browser; the key opens the sealed texts
                return {"types": [{"id": i, "name": n, "about": a, "on": i not in self.data["mute"]} for i, n, a in TYPES],
                        "push": {"ready": self.linked, "topic": topic(WATCH_KEY), "key": self.data["key"]}}
            if action == "set":    # "backup=off"
                kind, _, to = str(target).partition("=")
                if kind not in KINDS or to not in ("on", "off"):
                    raise ValueError("unknown notification")
                self.data["mute"] = sorted(set(self.data["mute"]) - {kind} | ({kind} if to == "off" else set()))
                self.save(); self.wake.set()
                return {}
            if action == "rekey":   # the password was changed: only phones that sign in again get the new key
                self.data["key"] = base64.b64encode(secrets.token_bytes(32)).decode()
                self.save()
                return {}
            if action == "test":
                if not WATCH_URL:
                    raise RuntimeError("Phone notifications are not set up on the Pi yet")
                ev = event("test", "info", "Test notification", "Notifications from the server reach this phone.", "test", self.clock())
            elif action == "login":
                ev = event("security", "info", "New sign-in", f"{str(target)[:80]} signed in to the dashboard.", f"login:{secrets.token_hex(3)}", self.clock())
            elif action == "lockout":
                ev = event("security", "bad", "Too many wrong passwords", "The dashboard login is locked. If that wasn't you, change the password.", "lockout", self.clock())
            elif action == "leaving" and target in ("reboot", "shutdown"):
                self.data["seen"]["leaving"] = target
                ev = event("server", "info", "Server is restarting" if target == "reboot" else "Server is shutting down",
                           "Back in about two minutes." if target == "reboot" else "Replug its power to start it again.", "server", self.clock())
            else:
                raise ValueError("unknown action")
            if action == "test":
                self.data["queue"].append(ev)
            else:
                self.add(ev)
            self.save()
        if action == "test":
            self.send()       # the caller sees why it failed
        elif action == "leaving":
            for step in (self.send, lambda: self.beat(target)):   # before the network goes; a failure must not stop the shutdown
                try:
                    step()
                except Exception as e:
                    print(f"leaving: {e}", flush=True)
        return {}

    def run(self):
        looked = beaten = -EVERY * 10.0
        while True:
            if self.clock_ok():
                if time.monotonic() - looked > EVERY - 5:   # a wake-up to send something is not a reading
                    looked = time.monotonic()
                    try:
                        self.look()
                    except Exception as e:   # never stop telling the watcher and the phones
                        print(f"look: {e}", flush=True)
                if time.monotonic() - beaten > 55:
                    try:
                        self.beat()
                        beaten = time.monotonic()
                    except Exception as e:
                        self.linked = False
                        print(f"beat: {e}", flush=True)
                try:
                    self.send()
                except Exception as e:
                    print(f"send: {e}", flush=True)
                self.save()
            self.wake.clear()
            if self.wake.wait(EVERY if self.clock_ok() else 5):
                time.sleep(1)


class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        try:
            req = json.loads(self.rfile.readline(4096))
            reply = {"ok": True, "data": self.server.notifier.handle(req.get("action"), req.get("target"))}
        except Exception as e:
            reply = {"ok": False, "error": str(e)[:300]}
        self.wfile.write(json.dumps(reply).encode() + b"\n")


def stopping(n):
    """A restart or shutdown that did not come from the dashboard: tell the watcher, so it waits before calling it an outage."""
    def stop(*_):
        if subprocess.run(["systemctl", "is-system-running"], capture_output=True, text=True).stdout.strip() == "stopping" and "leaving" not in n.data["seen"]:
            try:
                n.beat("reboot")
            except Exception:
                pass
        os._exit(0)
    return stop


def main():
    class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
        daemon_threads = True

    if os.path.exists(SOCKET):
        os.unlink(SOCKET)
    os.umask(0o117)
    n = Notifier()
    n.save()
    signal.signal(signal.SIGTERM, stopping(n))
    with Server(SOCKET, Handler) as server:
        try:   # the web app (another unprivileged user) reaches us through the dashboard's group
            gid = grp.getgrnam("homelab-dash").gr_gid
            for path, mode in ((SOCKET, 0o660), (os.path.dirname(SOCKET), 0o750)):
                os.chown(path, -1, gid)
                os.chmod(path, mode)
        except (KeyError, OSError) as e:
            print(f"socket group: {e}", flush=True)
        server.notifier = n
        threading.Thread(target=server.serve_forever, daemon=True).start()
        print(f"listening on {SOCKET}; phone push {'on' if WATCH_URL else 'not set up'}", flush=True)
        n.run()


if __name__ == "__main__":
    main()
