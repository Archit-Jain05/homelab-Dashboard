#!/usr/bin/env python3
"""homelab-dash helper: the only part of the dashboard that runs as root.

Listens on a unix socket and answers ONE JSON line per connection: {"action": ..., "target": ...}.
Only the actions in handle() exist, targets must be names it discovered itself, and nothing is passed to a shell.
Standard library only.
"""
import base64, collections, glob, grp, json, os, re, secrets, shutil, signal, socket, socketserver, subprocess, threading, time

SOCKET = os.environ.get("HELPER_SOCKET", "/run/homelab-dash/helper.sock")
GROUP = "homelab-dash"
REPOS = "/home/archit/repos"
SESSION_USER, SESSION_UID = "archit", 1000
NAMES = {"big-bear-immich": "Immich", "big-bear-nextcloud": "Nextcloud", "n8n": "n8n", "tailscale": "Tailscale", "moneymind": "MoneyMind"}
LINK_PORTS = {"big-bear-immich": 2283, "big-bear-nextcloud": 7580, "n8n": 5678}
PROXY_CONF = "/opt/stacks/proxy/nginx.conf"  # the public addresses (pi/proxy), when the proxy is installed
AUTH_FILE = os.environ.get("AUTH_FILE", "/etc/homelab-dash/auth.json")
SALT_HASH = re.compile(r"^([A-Za-z0-9+/]{22}==):([A-Za-z0-9+/]{43}=)$")  # base64 of a 16-byte salt and a 32-byte scrypt hash
PROTECTED = {"tailscale"}  # stopping or restarting it would cut off the dashboard itself
history = collections.deque(maxlen=60)  # one reading a minute, memory only (no disk writes)
SERVICES = ["cloudflared", "docker", "ssh", "smbd"]  # system services shown on the dashboard (read only)
net_last = {"at": 0.0, "rx": 0, "tx": 0}


def run(cmd, timeout=120):
    p = subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=timeout)
    return p.returncode, p.stdout, p.stderr


def read(path, default=""):
    try:
        with open(path, errors="replace") as f:
            return f.read()
    except OSError:
        return default


def meminfo(text):
    return {k: int(v.split()[0]) // 1024 for k, v in (l.split(":", 1) for l in text.splitlines() if ":" in l)}


def container_mb(cid):
    base = f"/sys/fs/cgroup/system.slice/docker-{cid}.scope"
    cur = int(read(f"{base}/memory.current", "0") or 0)
    inactive = next((int(l.split()[1]) for l in read(f"{base}/memory.stat").splitlines() if l.startswith("inactive_file ")), 0)
    return max(0, cur - inactive) // 1048576


def public_links(text=None):
    """Port on the Pi -> its public https address, read from the proxy's server blocks (each one's server_name and the
    port it proxies to). Empty when there is no proxy, so the Open buttons fall back to the Tailscale ports."""
    text = read(PROXY_CONF) if text is None else text
    links, name = {}, None
    for line in text.splitlines():
        if re.match(r"\s*server\s*\{", line):
            name = None
        m = re.match(r"\s*server_name\s+([a-z0-9][a-z0-9.-]*\.[a-z]{2,})\s*;", line)
        if m:
            name = m.group(1)
        m = re.search(r"proxy_pass\s+http://[0-9.]+:([0-9]+)", line)
        if m and name:
            links.setdefault(int(m.group(1)), f"https://{name}")
    return links


def container_state(s):
    """One container's docker State -> running, stopped or unhealthy. A stopped container keeps its last health result,
    so health counts only while it runs."""
    if s["Status"] == "restarting" or (s["Status"] == "running" and (s.get("Health") or {}).get("Status") == "unhealthy"):
        return "unhealthy"
    return "running" if s["Status"] == "running" else "stopped"


def group_apps(inspected, mem=container_mb, links=None):
    """Every container on the Pi -> one app per compose project, or per container started on its own; each app lists its containers."""
    groups = {}
    for c in inspected:
        project = (c["Config"].get("Labels") or {}).get("com.docker.compose.project") or c["Name"].lstrip("/")
        groups.setdefault(project, []).append(c)
    apps, links = [], public_links() if links is None else links
    for project, cs in groups.items():
        parts = sorted(({"name": c["Name"].lstrip("/"), "state": container_state(c["State"]),
                         "memMb": mem(c["Id"]) if c["State"]["Status"] == "running" else 0} for c in cs), key=lambda p: p["name"])
        running = sum(c["State"]["Status"] == "running" for c in cs)
        sick = any(p["state"] == "unhealthy" for p in parts)
        state = "unhealthy" if sick or 0 < running < len(cs) else "running" if running else "stopped"
        apps.append({"id": project, "name": NAMES.get(project, project), "state": state, "running": running > 0,
                     "memMb": sum(p["memMb"] for p in parts), "containers": parts,
                     "port": LINK_PORTS.get(project), "url": links.get(LINK_PORTS.get(project)), "protected": project in PROTECTED})
    order = list(NAMES)
    return sorted(apps, key=lambda a: (order.index(a["id"]) if a["id"] in order else 99, a["id"]))


def containers():
    ids = run(["docker", "ps", "-aq"])[1].split()
    return json.loads(run(["docker", "inspect", *ids])[1]) if ids else []


def repos():
    try:
        return sorted(d for d in os.listdir(REPOS) if os.path.isdir(f"{REPOS}/{d}/.git"))
    except OSError:
        return []


def user_systemctl(*args):
    return run(["runuser", "-u", SESSION_USER, "--", "env", f"XDG_RUNTIME_DIR=/run/user/{SESSION_UID}", "systemctl", "--user", *args])


# ---- Claude "hi" sender: claude-hi (as the login user) starts each account's 5-hour window, now or at its own daily time ----
HI_DIR = f"/home/{SESSION_USER}/.config/systemd/user"
HI_TIMER = f"{HI_DIR}/claude-hi.timer"   # the earlier single timer (every account at one time); retired when an account gets its own
HI_STATE = f"/home/{SESSION_USER}/.local/state/claude-hi/last"
CSWAP_PATH = f"/home/{SESSION_USER}/.local/bin:/usr/local/bin:/usr/bin:/bin"
HHMM = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")


def as_user(cmd, content=None):
    """A fixed command as the login user, so files in its home are written by it, never by root (no symlink tricks)."""
    p = subprocess.run(["runuser", "-u", SESSION_USER, "--", *cmd], input=content, capture_output=True, text=True, errors="replace", timeout=60)
    return p.returncode, p.stdout, p.stderr


def hi_timer(n):
    return f"{HI_DIR}/claude-hi-{n}.timer"


def timer_unit(at, n=None):
    """The daily timer: for account n (it starts claude-hi@n.service), or the earlier one for every account (claude-hi.service)."""
    who, unit = (f"Claude account {n}", f"Unit=claude-hi@{n}.service\n") if n is not None else ("every Claude account", "")
    return f"[Unit]\nDescription=Say hi from {who} at {at} (homelab dashboard)\n\n[Timer]\nOnCalendar=*-*-* {at}:00\n{unit}\n[Install]\nWantedBy=timers.target\n"


def timer_at(path):
    m = re.search(r"^OnCalendar=\*-\*-\* ([0-9]{2}:[0-9]{2}):00$", read(path), re.M)
    return m.group(1) if m else None


_hi_accounts = (0.0, [])


def hi_accounts(fresh=False):
    """The accounts cswap holds, [{"number", "label"}]. Kept for five minutes: the snapshot is read every few seconds and cswap takes a moment."""
    global _hi_accounts
    when, known = _hi_accounts
    if fresh or time.time() - when > 300:
        code, out, _ = as_user(["env", f"PATH={CSWAP_PATH}", "cswap", "list", "--json"])
        try:
            listed = json.loads(out[out.index("{"):])["accounts"] if not code and "{" in out else None
        except (ValueError, KeyError):
            listed = None
        if isinstance(listed, list):
            known = [{"number": a["number"], "label": str(a.get("email") or f"Account {a['number']}")} for a in listed if isinstance(a, dict) and isinstance(a.get("number"), int)]
            _hi_accounts = (time.time(), known)
    return known


def claude_hi():
    legacy = timer_at(HI_TIMER)
    accounts = []
    for a in hi_accounts():
        mine = read(f"{HI_STATE}.{a['number']}").split()   # "<unix time> ok|failed"
        good = len(mine) == 2 and mine[0].isdigit() and mine[1] in ("ok", "failed")
        accounts.append({"number": a["number"], "label": a["label"], "at": timer_at(hi_timer(a["number"])) or legacy,
                         "lastAt": int(mine[0]) if good else None, "lastOk": mine[1] == "ok" if good else None})
    times = sorted({a["at"] for a in accounts if a["at"]}) or ([legacy] if legacy else [])
    last = read(HI_STATE).split()
    ok = len(last) >= 3 and last[0].isdigit() and last[1] in ("ok", "failed") and re.fullmatch(r"[0-9]+/[0-9]+", last[2])
    state = user_systemctl("show", "claude-hi.service", "-p", "ActiveState")[1]
    running = "ActiveState=activating" in state or any("ActiveState=activating" in user_systemctl("show", f"claude-hi@{a['number']}.service", "-p", "ActiveState")[1] for a in accounts)
    # "at" is the earliest of the accounts' times (what clients from before per-account times show); "accounts" has each one's own
    return {"at": times[0] if times else None, "accounts": accounts, "lastAt": int(last[0]) if ok else None, "lastOk": last[1] == "ok" if ok else None,
            "lastText": last[2] if ok else "", "running": running}


def set_hi_time(n, at):
    """Account n's daily time, or off. Writes its timer as the login user, then has systemd pick it up."""
    path = hi_timer(n)
    if at == "off":
        user_systemctl("disable", "--now", f"claude-hi-{n}.timer")
        code, out, err = as_user(["rm", "-f", path])
        user_systemctl("daemon-reload")
        return code, out, err
    code, out, err = as_user(["tee", path], timer_unit(at, n))
    if not code:
        user_systemctl("daemon-reload")
        code, out, err = user_systemctl("enable", "--now", f"claude-hi-{n}.timer")
        user_systemctl("restart", f"claude-hi-{n}.timer")   # a changed time takes effect now
    return code, out, err


def schedule_hi(target):
    """"N=HH:MM" or "N=off" for one account; "HH:MM" or "off" for every account (what clients from before per-account times send)."""
    m = re.fullmatch(r"([0-9]{1,3})=(.+)", target) if isinstance(target, str) else None
    when = m.group(2) if m else target
    if not (isinstance(when, str) and (when == "off" or HHMM.match(when))):
        raise ValueError("the time must be HH:MM (24-hour) or off")
    numbers = [a["number"] for a in hi_accounts(fresh=True)]
    if m and int(m.group(1)) not in numbers:
        raise ValueError("unknown account")
    wanted = [int(m.group(1))] if m else numbers
    legacy = timer_at(HI_TIMER)
    if not numbers:   # cswap can't be read: the one timer for every account, as before
        if when == "off":
            user_systemctl("disable", "--now", "claude-hi.timer")
            code, out, err = as_user(["rm", "-f", HI_TIMER])
        else:
            code, out, err = as_user(["tee", HI_TIMER], timer_unit(when))
            if not code:
                user_systemctl("daemon-reload")
                code, out, err = user_systemctl("enable", "--now", "claude-hi.timer")
                user_systemctl("restart", "claude-hi.timer")
        user_systemctl("daemon-reload")
        return code, out, err
    if legacy:   # the earlier timer covers every account: give each of the others its time, then retire it
        for n in numbers:
            if n not in wanted and timer_at(hi_timer(n)) is None:
                set_hi_time(n, legacy)
        user_systemctl("disable", "--now", "claude-hi.timer")
        as_user(["rm", "-f", HI_TIMER])
    result = (0, "", "")
    for n in wanted:
        r = set_hi_time(n, when)
        result = r if r[0] else result
    return result


def sessions():
    names = repos()
    if not names:
        return []
    out = user_systemctl("show", *[f"claude-rc@{n}" for n in names], "-p", "ActiveState", "-p", "MemoryCurrent")[1]
    result = []
    for name, block in zip(names, out.strip().split("\n\n")):
        kv = dict(l.split("=", 1) for l in block.splitlines() if "=" in l)
        mb = int(kv["MemoryCurrent"]) // 1048576 if kv.get("MemoryCurrent", "").isdigit() else 0
        running = kv.get("ActiveState") in ("active", "activating", "reloading")
        result.append({"name": name, "running": running, "starting": kv.get("ActiveState") == "activating", "memMb": mb if running else 0})
    return result


LIVE_DIR = f"/home/{SESSION_USER}/.claude/sessions"


def live_sessions(folder=None, proc="/proc"):
    """Every Claude Code session open on the Pi now, wherever it was started (a terminal, a project's server): Claude keeps
    <pid>.json per session. Only real ones count: the process must still run and have started when the file says."""
    home, out = f"/home/{SESSION_USER}", []
    for path in glob.glob(f"{glob.escape(folder or LIVE_DIR)}/*.json"):
        try:
            d = json.loads(read(path)[:20000])
            pid = int(d["pid"])
            stat = read(f"{proc}/{pid}/stat").rsplit(")", 1)[1].split()   # after the name, which may hold spaces
            if str(d.get("procStart")) != stat[19]:
                continue   # the number was reused by another program
            rss = re.search(r"^VmRSS:\s+(\d+)", read(f"{proc}/{pid}/status"), re.M)
            cwd = str(d.get("cwd") or "")
            project = cwd[len(REPOS) + 1:].split("/")[0] if cwd.startswith(REPOS + "/") else None
            where = "~" + cwd[len(home):] if cwd == home or cwd.startswith(home + "/") else cwd
            out.append({"id": str(pid), "name": str(d.get("name") or project or where)[:80], "where": project or where[:80], "project": project,
                        "busy": d.get("status") == "busy", "startedAt": int(d.get("startedAt") or 0) // 1000, "memMb": int(rss.group(1)) // 1024 if rss else 0,
                        "managed": "claude-rc@" in read(f"{proc}/{pid}/cgroup")})   # its memory is already in the project's server
        except (ValueError, KeyError, IndexError, TypeError):
            continue
    return sorted(out, key=lambda s: -s["startedAt"])


def stop_live(target, live=None, kill=os.kill):
    """Ends one open Claude session, as Ctrl+C twice would: SIGTERM, and only to a pid live_sessions() lists right now (so a
    reused number, a stranger's process or text from outside never gets a signal)."""
    found = [s for s in (live_sessions() if live is None else live) if isinstance(target, str) and s["id"] == target]
    if not found:
        raise ValueError("that session is not open any more")
    kill(int(target), signal.SIGTERM)


def alert_text(stamp):
    """'/var/lib/pi-disk-trend/sent.disk-Power_Cycle_Count' -> ('Disk trend: disk Power Cycle Count', True)"""
    source = os.path.basename(os.path.dirname(stamp)).removeprefix("pi-").replace("-", " ")
    kind = os.path.basename(stamp).removeprefix("sent.").replace("_", " ").replace("-", " ")
    attention = not re.search(r"\b(recovered|fixed|ok|updated|resume|trust)\b", kind)
    return f"{source.capitalize()}: {kind}", attention


def alerts(pattern="/var/lib/pi-*/sent.*", now=None):
    now = now or time.time()
    found = []
    for f in glob.glob(pattern):
        t = read(f).replace("\0", "").strip()
        if t.isdigit() and now - int(t) < 14 * 86400:
            text, attention = alert_text(f)
            found.append({"text": text, "at": int(t), "attention": attention})
    return sorted(found, key=lambda a: -a["at"])[:8]


def backup():
    lines = read("/DATA/backups/last.txt").splitlines()
    failed = [l for l in lines if l.startswith("FAILED") and l.removeprefix("FAILED").strip()]
    at = os.path.getmtime("/DATA/backups/last.txt") if lines else None
    running = run(["systemctl", "is-active", "pi-backup"])[1].strip() in ("activating", "active")
    return {"at": int(at) if at else None, "ok": bool(lines) and not failed, "running": running}


def watch_issues(folders=("/var/lib/pi-fswatch/issues", "/var/lib/pi-health/problems")):
    """What the Pi's own disk/power and health watchers say is wrong right now, one sentence each (empty: all well)."""
    disk, health = ([l.strip() for l in read(f).splitlines() if l.strip()][:10] for f in folders)
    return [{"source": "disk", "text": l[:300]} for l in disk] + [{"source": "health", "text": l.partition("|")[2][:300] or l[:300]} for l in health]


def heal(path="/var/lib/pi-heal/last.txt"):
    """The last self-repair (pi-heal): when it ended, what it did and what is still wrong."""
    lines = read(path).splitlines()
    if len(lines) < 2:
        return None
    pick = lambda word: [l[len(word) + 1:][:300] for l in lines[2:] if l.startswith(word + " ")][:8]
    return {"at": int(os.path.getmtime(path)), "summary": lines[1][:100], "actions": pick("ACTION"), "problems": pick("PROBLEM")}


# ---- The fan: ~/scripts/fan/temp_fan_control.py (temp-control.service) owns the relay and the safety limits. It says what it
# does in FAN_STATE, and obeys "<auto|on|off> <number>" in FAN_COMMAND, which is in memory: after a restart it is auto again.
FAN_STATE, FAN_COMMAND = "/dev/shm/homelab-fan.json", "/run/homelab-fan/mode"


def fan(now=None):
    """{"on", "mode", "high", "low"}, or None when there is no fan service (or it stopped saying anything)."""
    try:
        if (now or time.time()) - os.stat(FAN_STATE).st_mtime > 30:
            return None
        d = json.loads(read(FAN_STATE)[:1000])
        return {"on": d["on"] is True, "mode": d["mode"] if d["mode"] in ("on", "off") else "auto", "high": round(float(d["high"])), "low": round(float(d["low"])), "command": str(d["command"])}
    except (OSError, ValueError, KeyError, TypeError):
        return None


def set_fan(mode, wait=4.0):
    if mode not in ("auto", "on", "off"):
        raise ValueError("the fan can be auto, on or off")
    if not fan():
        raise RuntimeError("The fan service is not running on the Pi")
    command = f"{mode} {time.time_ns()}"
    folder = os.path.dirname(FAN_COMMAND)
    os.makedirs(folder, exist_ok=True)
    os.chmod(folder, 0o755)   # main() sets a strict umask for the socket, and the fan script runs as the login user
    with open(FAN_COMMAND + ".tmp", "w") as f:
        f.write(command)
    os.chmod(FAN_COMMAND + ".tmp", 0o644)
    os.replace(FAN_COMMAND + ".tmp", FAN_COMMAND)
    until = time.monotonic() + wait
    while (fan() or {}).get("command") != command:
        if time.monotonic() > until:
            raise RuntimeError("The fan did not answer")
        time.sleep(0.1)


def temperature():
    return int(read("/sys/class/thermal/thermal_zone0/temp", "0") or 0) // 1000


def net_totals(text):
    """/proc/net/dev -> (received, sent) bytes over every interface but loopback and Tailscale (its traffic is counted on eth0/wlan0 too)."""
    rx = tx = 0
    for line in text.splitlines()[2:]:
        name, _, rest = line.partition(":")
        f = rest.split()
        if len(f) >= 9 and name.strip() != "lo" and not name.strip().startswith("tailscale"):
            rx, tx = rx + int(f[0]), tx + int(f[8])
    return rx, tx


def net_rate(now=None, text=None):
    """Bytes a second received and sent since the previous reading (0 on the first)."""
    now = time.time() if now is None else now
    rx, tx = net_totals(read("/proc/net/dev") if text is None else text)
    dt, last = now - net_last["at"], dict(net_last)
    net_last.update(at=now, rx=rx, tx=tx)
    if not last["at"] or dt <= 0 or rx < last["rx"] or tx < last["tx"]:
        return 0, 0
    return round((rx - last["rx"]) / dt), round((tx - last["tx"]) / dt)


def load():
    return [float(x) for x in (read("/proc/loadavg", "0 0 0").split() + ["0", "0", "0"])[:3]]


def os_name(text):
    m = re.search(r'^PRETTY_NAME="?([^"\n]*)', text, re.M)
    return m.group(1) if m else "Linux"


def host():
    u = os.uname()
    return {"name": u.nodename, "kernel": u.release, "os": os_name(read("/etc/os-release")), "model": read("/proc/device-tree/model").strip("\0 \n"),
            "cpus": os.cpu_count() or 1, "load": load()}


def services():
    states = run(["systemctl", "is-active", *SERVICES], timeout=10)[1].split()
    return [{"name": n, "active": (states[i] if i < len(states) else "") == "active"} for i, n in enumerate(SERVICES)]


def reading():
    m = meminfo(read("/proc/meminfo"))
    d = shutil.disk_usage("/")
    rx, tx = net_rate()
    return {"freeMb": m.get("MemAvailable", 0), "tempC": temperature(), "diskUsedPct": round(100 * d.used / d.total), "totalMb": m.get("MemTotal", 0), "diskGb": round(d.total / 1e9),
            "load": load()[0], "rxBps": rx, "txBps": tx}


by_hand = set()  # apps stopped from the dashboard since they last ran: not a fault, so no alert


def snapshot():
    r, apps, ses, live = reading(), group_apps(containers()), sessions(), live_sessions()
    for a in apps:
        a["byHand"] = a["id"] in by_hand
    used = r["totalMb"] - r["freeMb"]
    listed = sum(a["memMb"] for a in apps) + sum(s["memMb"] for s in ses) + sum(s["memMb"] for s in live if not s["managed"])
    errors = len(re.findall(r"I/O error|EXT4-fs error|usb [0-9.-]+: reset", run(["dmesg"])[1]))
    trend = list(history) or [r]
    uptime = int(float((read("/proc/uptime", "0").split() or ["0"])[0]))
    return {"totalMb": r["totalMb"], "systemMb": max(0, used - listed), "tempC": r["tempC"], "diskUsedPct": r["diskUsedPct"], "diskGb": r["diskGb"], "uptimeS": uptime,
            "diskErrors": errors, "backup": backup(), "apps": apps, "sessions": ses, "liveSessions": live, "alerts": alerts(), "claudeHi": claude_hi(),
            "fan": fan(), "issues": watch_issues(), "heal": heal(), "bootId": read("/proc/sys/kernel/random/boot_id").strip(), "freeMb": r["freeMb"],
            "host": host(), "services": services(), "net": {"rxBps": r["rxBps"], "txBps": r["txBps"]},
            "trends": {"memory": [t["freeMb"] for t in trend], "temp": [t["tempC"] for t in trend], "disk": [t["diskUsedPct"] for t in trend],
                       "load": [t.get("load", 0) for t in trend], "rx": [t.get("rxBps", 0) for t in trend], "tx": [t.get("txBps", 0) for t in trend]}}


cache = {"at": 0.0, "data": None, "gen": 0}  # gen goes up with every action
cache_lock = threading.Lock()


def cached_snapshot():
    with cache_lock:  # several screens polling must not multiply the docker calls
        if time.time() - cache["at"] > 4:
            gen = cache["gen"]
            data = snapshot()
            # a reading taken while an action ran (a 50 s Immich stop) is shown once but not kept: the next one is fresh
            cache.update(data=data, at=time.time() if gen == cache["gen"] else 0.0)
        return cache["data"]


def set_password(target, path=None):
    """The dashboard's "change password": store the new salt and hash (the web server hashed it; the password never
    comes here) and a new login secret, so every session and phone token ends. Widget keys keep their own secret."""
    path = path or AUTH_FILE
    m = SALT_HASH.match(target or "")
    if not m:
        raise ValueError("bad password hash")
    with open(path) as f:
        old = json.load(f)
    data = dict(old, salt=m.group(1), hash=m.group(2), secret=base64.b64encode(secrets.token_bytes(32)).decode(),
                wsecret=old.get("wsecret") or old["secret"])
    fd = os.open(path + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o640)
    with os.fdopen(fd, "w") as f:
        json.dump(data, f)
    if os.geteuid() == 0:
        os.chown(path + ".tmp", 0, grp.getgrnam(GROUP).gr_gid)
    os.replace(path + ".tmp", path)


def handle(action, target=None, runner=run):
    if action == "snapshot":
        return cached_snapshot()
    if action in ("app.start", "app.stop", "app.restart", "app.logs"):
        # an app is a compose project, or a container started on its own (docker run); the same ids group_apps gives out
        alone = {}
        for c in containers():
            project = (c["Config"].get("Labels") or {}).get("com.docker.compose.project")
            alone[project or c["Name"].lstrip("/")] = not project
        if not isinstance(target, str) or target not in alone:
            raise ValueError("unknown app")
        verb = action.split(".")[1]
        if verb == "logs":
            code, out, err = runner(["docker", "logs", "--tail", "60", target] if alone[target] else ["docker", "compose", "-p", target, "logs", "--tail", "60", "--no-color"], 60)
            return {"logs": (out + err)[-40000:]}
        if target in PROTECTED and verb != "start":
            raise ValueError("this app keeps the dashboard reachable and cannot be stopped from here")
        code, out, err = runner(["docker", verb, target] if alone[target] else ["docker", "compose", "-p", target, verb], 300)
        if not code:
            (by_hand.add if verb == "stop" else by_hand.discard)(target)
    elif action in ("session.start", "session.stop"):
        if target not in repos():
            raise ValueError("unknown project")
        code, out, err = user_systemctl(action.split(".")[1], f"claude-rc@{target}")
    elif action == "live.stop":
        stop_live(target)
        code, out, err = 0, "", ""
    elif action == "claude.hi":   # the user service runs claude-hi as the login user; this only starts it
        code, out, err = user_systemctl("start", "--no-block", "claude-hi.service")
    elif action == "claude.schedule":   # "N=HH:MM" or "N=off" for one account; "HH:MM" or "off" for all of them
        code, out, err = schedule_hi(target)
    elif action == "backup.run":
        code, out, err = runner(["systemctl", "start", "--no-block", "pi-backup"], 30)
    elif action == "fan.set":
        set_fan(target)
        code, out, err = 0, "", ""
    elif action == "pi.reboot":   # queued, so the answer gets back before the network goes
        code, out, err = runner(["systemctl", "--no-block", "reboot"], 30)
    elif action == "pi.shutdown":   # queued too. Nothing here can switch the Pi back on: its power has to be unplugged and plugged in
        code, out, err = runner(["systemctl", "--no-block", "poweroff"], 30)
    elif action == "auth.password":
        set_password(target)
        code, out, err = 0, "", ""
    else:
        raise ValueError("unknown action")
    cache["gen"] += 1
    cache["at"] = 0.0
    if code:
        raise RuntimeError((err or out).strip()[-300:] or f"exit {code}")
    return {}


class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        try:
            req = json.loads(self.rfile.readline(4096))
            reply = {"ok": True, "data": handle(req.get("action"), req.get("target"))}
            if req.get("action") not in ("snapshot", "app.logs"):
                print(f"action {req.get('action')} {req.get('target') or ''} ok", flush=True)
        except Exception as e:  # report to the caller, keep serving
            reply = {"ok": False, "error": str(e)[:300]}
            print(f"request failed: {e}", flush=True)
        self.wfile.write(json.dumps(reply).encode() + b"\n")


def sampler():
    while True:
        try:
            history.append(reading())
        except Exception as e:
            print(f"sampler: {e}", flush=True)
        time.sleep(60)


def main():
    class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
        daemon_threads = True

    if os.path.exists(SOCKET):
        os.unlink(SOCKET)
    os.umask(0o117)
    with Server(SOCKET, Handler) as server:
        os.chown(SOCKET, 0, grp.getgrnam(GROUP).gr_gid)
        os.chown(os.path.dirname(SOCKET), 0, grp.getgrnam(GROUP).gr_gid)
        os.chmod(SOCKET, 0o660)
        threading.Thread(target=sampler, daemon=True).start()
        print(f"listening on {SOCKET}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
