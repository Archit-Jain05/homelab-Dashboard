#!/usr/bin/env python3
"""Gives every app on the Pi time to close its files whenever it is stopped: from the dashboard, with docker, and when the Pi
restarts or shuts down. Docker's own limit is 10 seconds, then it kills; this Pi's apps often need longer, and a database that is
killed has to repair itself (2026-12-23: Nextcloud's "was not properly shut down").

    sudo python3 clean-stop.py          shows what would change
    sudo python3 clean-stop.py --apply  changes it

It adds stop_grace_period to each service in the app's compose.yaml (the first original stays beside it) and lets Docker Compose
make the containers again with the same images and data. A stopped app stays stopped, a running one restarts once. Safe to run again."""
import glob, os, re, subprocess, sys

import yaml

GRACE = 60  # seconds. docker.service itself is given 90 at shutdown, and Docker takes this + 5
SKIP = {"tailscale", "proxy"}  # nothing to lose in them, and making them again would cut the connection this is run over
FOLDERS = ["/opt/stacks/*", "/home/archit/apps/moneymind", "/home/archit/apps/pocketdesk"]  # not all of apps/: old copies are kept there
KEPT = "compose.yaml.before-clean-stop"


def content(path):
    with open(path) as f:
        return f.read()


def extra(app, service, spec):
    """What a service needs to stop well. A container's first process ignores a stop signal it has no handler for, so those get
    Docker's small init in front of them; without it they would only sit out the time and be killed anyway."""
    want = {"stop_grace_period": f"{GRACE}s"}
    if app in ("moneymind", "pocketdesk"):  # a bare node server
        want["init"] = True
    if "cron" in f"{service} {spec.get('entrypoint')} {spec.get('command')}":  # Nextcloud's: its image asks for Apache's signal, which cron ignores
        want.update(init=True, stop_signal="SIGTERM")
    return {k: v for k, v in want.items() if k not in spec}


def add(text, app):
    """compose.yaml with the missing lines put in: everything else, comments too, stays as it was."""
    before = yaml.safe_load(text)
    out, inside, depth = [], False, None
    for line in text.splitlines(keepends=True):
        out.append(line)
        if re.match(r"\S", line) and not line.startswith("#"):
            inside, depth = bool(re.match(r"services:\s*(#.*)?$", line)), None
            continue
        m = inside and re.match(r"""( +)["']?([\w.-]+)["']?:\s*(#.*)?$""", line)
        if m and depth in (None, len(m[1])):
            depth = len(m[1])
            for key, value in extra(app, m[2], before["services"][m[2]]).items():
                out.append(f"{m[1]}  {key}: {str(value).lower() if value is True else value}\n")
    new = "".join(out)
    after = yaml.safe_load(new)
    for name, spec in before["services"].items():
        want = {**spec, **extra(app, name, spec)}
        if after["services"][name] != want:
            raise ValueError(f"cannot place the lines for {name}; the file is left as it was")
    if {k: v for k, v in after.items() if k != "services"} != {k: v for k, v in before.items() if k != "services"} or after["services"].keys() != before["services"].keys():
        raise ValueError("cannot change this file safely; it is left as it was")
    return new


def compose(folder, *args):
    env = {**os.environ, "AppID": os.path.basename(folder), "TZ": os.path.realpath("/etc/localtime").split("zoneinfo/")[-1]}
    return subprocess.run(["docker", "compose", *args], cwd=folder, env=env, capture_output=True, text=True, timeout=600)


def write(path, text, like):
    fd = os.open(path + ".new", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)  # these files hold passwords
    with os.fdopen(fd, "w") as f:
        f.write(text)
        os.fchown(fd, like.st_uid, like.st_gid)
        os.fchmod(fd, like.st_mode & 0o777)
    os.replace(path + ".new", path)


def main(apply):
    failed = 0
    for path in sorted(p for f in FOLDERS for p in glob.glob(f"{f}/compose.yaml")):
        folder = os.path.dirname(path)
        app = os.path.basename(folder)
        if app in SKIP:
            continue
        text = content(path)
        try:
            new = add(text, app)
        except (ValueError, KeyError, TypeError, AttributeError, yaml.YAMLError) as e:
            failed += 1
            print(f"{app}: {e}")
            continue
        if new == text:
            print(f"{app}: already set")
            continue
        running = bool(compose(folder, "ps", "--status", "running", "-q").stdout.strip())
        if not apply:
            print(f"{app}: would get {GRACE} seconds to stop, and {'restart once' if running else 'stay stopped'}")
            continue
        like = os.stat(path)
        if not os.path.exists(f"{folder}/{KEPT}"):
            write(f"{folder}/{KEPT}", text, like)
        write(path, new, like)
        done = compose(folder, "up", "-d", "--pull", "never", "--no-build", "-t", str(GRACE)) if running else compose(folder, "create", "--pull", "never", "--no-build")
        if done.returncode:
            failed += 1
            write(path, text, like)
            print(f"{app}: Docker refused, so its file is back as it was: {done.stderr.strip()[-300:]}")
        else:
            print(f"{app}: gets {GRACE} seconds to stop now ({'running' if running else 'still stopped'})")
    return 1 if failed else 0


if __name__ == "__main__":
    if os.geteuid():
        sys.exit("run it with sudo")
    sys.exit(main("--apply" in sys.argv[1:]))
