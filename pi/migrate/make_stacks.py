#!/usr/bin/env python3
"""Turn CasaOS compose files into plain ones under /opt/stacks, and prove nothing but CasaOS metadata changed.
Run as root. Changes no container. Re-runnable."""
import json, os, re, subprocess, sys, yaml

SRC, DST = "/var/lib/casaos/apps", "/opt/stacks"
APPS = ["big-bear-immich", "big-bear-nextcloud", "n8n", "tailscale"]


def strip(x):
    """Drop CasaOS-only keys: x-casaos blocks and the store icon label."""
    if isinstance(x, dict):
        out = {k: strip(v) for k, v in x.items() if k not in ("x-casaos",) and not (k == "icon" and "CasaOS" in str(v))}
        return {k: v for k, v in out.items() if not (k == "labels" and v == {})}
    if isinstance(x, list):
        return [strip(v) for v in x if not (isinstance(v, str) and v.startswith("icon=") and "CasaOS" in v)]
    return x


def env_of(container, name):
    out = subprocess.run(["docker", "inspect", container, "--format", "{{range .Config.Env}}{{println .}}{{end}}"],
                         capture_output=True, text=True, check=True).stdout
    return next((l.split("=", 1)[1] for l in out.splitlines() if l.startswith(name + "=")), "")


def resolved(path, env):
    """What docker compose would actually run, minus CasaOS metadata."""
    out = subprocess.run(["docker", "compose", "-f", path, "config", "--format", "json"], capture_output=True, text=True,
                         env={**os.environ, **env}, check=True).stdout
    d = strip(json.loads(out))
    d.pop("name", None)
    return d


bad = 0
for app in APPS:
    old = f"{SRC}/{app}/docker-compose.yml"
    new = f"{DST}/{app}/compose.yaml"
    env = {"AppID": app}
    text = open(old).read()
    if re.search(r"\$\{?TZ\b", text):
        env["TZ"] = env_of(app, "TZ") or "Asia/Kolkata"
    for name, value in env.items():
        text = re.sub(r"(?<!\$)\$(\{" + name + r"\}|" + name + r"\b)", lambda _: value, text)
    doc = strip(yaml.safe_load(text))
    doc["name"] = app  # same project name = same containers, networks and volumes
    os.makedirs(os.path.dirname(new), mode=0o755, exist_ok=True)
    fd = os.open(new, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)  # compose files hold passwords
    with os.fdopen(fd, "w") as f:
        f.write(f"# {app}: plain Docker Compose. Run from this folder:  sudo docker compose up -d\n")
        yaml.safe_dump(doc, f, sort_keys=False, width=1000)
    a, b = resolved(old, env), resolved(new, {})
    same = a == b
    bad += not same
    print(f"{app:20s} {os.path.getsize(new):6d} bytes  equivalent={'yes' if same else 'NO'}  casaos-left={open(new).read().lower().count('casaos')}")
    if not same:
        for k in set(a) | set(b):
            if a.get(k) != b.get(k):
                print("   differs in:", k)
sys.exit(1 if bad else 0)
