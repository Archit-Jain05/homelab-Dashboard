"""Fills the apps page from GitHub Releases, then rewrites its data.json.   python sync.py <site folder>

For each app in apps.json with a "repo", reads its latest published release (version, date, notes, older versions) and
the SHA-256 and size GitHub reports for each file, and caches the result in releases.json beside this script. build.py
merges the cache over apps.json. An app whose release can't be read keeps what it had; an app with no release (Homelab)
stays as written in apps.json. Run by hook.py when GitHub sends a release event, and a few minutes after boot (crontab @reboot) to catch releases made while the Pi was off."""
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

import build

HERE = Path(__file__).parent
CACHE = HERE / "releases.json"


def fetch(repo):
    req = urllib.request.Request(f"https://api.github.com/repos/{repo}/releases?per_page=10",
                                 headers={"Accept": "application/vnd.github+json", "User-Agent": "apps-site-sync"})
    if token := os.environ.get("GITHUB_TOKEN"):  # optional: lifts the 60 requests an hour limit
        req.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def notes(body, names):
    """The release text as short lines: bullets unwrapped, the file list dropped (the page lists the files itself)."""
    out = []
    for line in (body or "").splitlines():
        if line.lstrip().startswith("#"):
            continue  # a heading ("What's new") only labels what follows
        line = re.sub(r"^\s*[-*+]\s+", "", line.strip())
        line = re.sub(r"[*_`]{1,3}", "", line)
        if line and not any(line.startswith(n) for n in names):
            out.append(line[:400])
    return out[:12]


def release_files(app, rel):
    """The downloads one release itself carries (an older release's own files), each with the digest GitHub reports."""
    out = []
    for rule in app["assets"]:
        found = next(((a, m) for a in rel["assets"] if (m := re.match(rule["match"], a["name"]))), None)
        if not found:
            continue
        a, m = found
        digest = (a.get("digest") or "").removeprefix("sha256:")
        if re.fullmatch(r"[0-9a-f]{64}", digest):
            out.append({"label": rule["label"], "platform": rule["platform"], "requires": rule["requires"],
                        "version": m.group(1) if m.groups() else rel["tag_name"].lstrip("v"), "file": a["name"],
                        "url": a["browser_download_url"], "bytes": a["size"], "sha256": digest})
    return out


def past(app, rel):
    """One older release for the archive: what it said and what it carried."""
    files = release_files(app, rel)
    return {"version": rel["tag_name"].lstrip("v"), "tag": rel["tag_name"], "date": rel["published_at"][:10],
            "notes": notes(rel["body"], [d["file"] for d in files])[:8], "downloads": files}


def entry(app, releases):
    """What a release changes in app, or None when it can't be used (no release, or a file with no digest)."""
    rels = [r for r in releases if not r["draft"] and not r["prerelease"]]
    if not rels:
        return None
    r, older = rels[0], rels[1:]
    tag = r["tag_name"]
    downloads, latest = [], 0
    for rule in app["assets"]:
        # a release doesn't always re-attach every file (an Android-only fix has no new Windows installer): each file
        # comes from the newest release that has it, under that release's version
        for rel in rels:
            found = next(((a, m) for a in rel["assets"] if (m := re.match(rule["match"], a["name"]))), None)
            if not found:
                continue
            a, m = found
            digest = (a.get("digest") or "").removeprefix("sha256:")
            if not re.fullmatch(r"[0-9a-f]{64}", digest):
                if rel is r:
                    return None  # GitHub hasn't finished the file: try again at the next run
                continue
            latest += rel is r
            downloads.append({"label": rule["label"], "platform": rule["platform"], "requires": rule["requires"],
                              "version": m.group(1) if m.groups() else rel["tag_name"].lstrip("v"), "file": a["name"],
                              "url": a["browser_download_url"], "bytes": a["size"], "sha256": digest})
            break
    if not latest:  # nothing in the newest release yet: keep what the page had
        return None
    return {"version": tag.lstrip("v"), "released": r["published_at"][:10],
            "notes": notes(r["body"], [d["file"] for d in downloads]) or app.get("notes", []), "downloads": downloads,
            "history": [past(app, o) for o in older[:9]]}


def sync(get=fetch, apps=None):
    """Reads the releases into the cache. Returns (changed, failed): whether the cache changed, and whether any app couldn't be read."""
    failed = False
    apps = apps or json.loads((HERE / "apps.json").read_text("utf-8"))
    cache = json.loads(CACHE.read_text("utf-8")) if CACHE.exists() else {}
    for app in apps:
        if "repo" not in app:
            continue
        try:
            found = entry(app, get(app["repo"]))
        except (OSError, ValueError, KeyError) as err:
            print(f"{app['name']}: kept the last release ({err})")
            failed = True
            continue
        if found:
            cache[app["name"]] = found
            print(f"{app['name']}: {found['version']}")
        else:
            print(f"{app['name']}: no usable release yet, kept what it had")
    text = json.dumps(cache, indent=1)
    changed = not CACHE.exists() or CACHE.read_text("utf-8") != text
    if changed:
        tmp = CACHE.with_suffix(f".{os.getpid()}.tmp")   # its own: the webhook, the boot check and a manual run can overlap
        tmp.write_text(text, "utf-8", newline="\n")
        tmp.replace(CACHE)
    return changed, failed


if __name__ == "__main__":
    changed, failed = sync()
    if not changed:
        print("no new releases")
    # only the data: the page itself (ui/, built on the PC) is copied by deploy.sh and never written here
    build.write_data(sys.argv[1])
    sys.exit(1 if failed else 0)  # non-zero lets the boot check try again (no network yet)
