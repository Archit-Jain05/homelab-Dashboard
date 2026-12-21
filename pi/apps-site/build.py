"""Builds the apps download page.   python build.py <site folder>

The site folder holds the downloads in dl/. This writes index.html and copies style.css, fonts/ and icons/ beside them.
apps.json is the list (versions, dates, release notes, older versions); each file's size and SHA-256 are read from the file
itself, so the page can't drift from what is served; a download with a "url" lives on GitHub Releases and keeps its size and
SHA-256 in apps.json. Apps with a "repo" are filled from their latest GitHub release by sync.py (releases.json); to release one, publish it on GitHub.
To release a hosted app (no repo): put the new file in dl/, update its entry in apps.json (version, released, notes, file names), build, deploy.sh. Older versions link to the GitHub releases."""
import datetime
import hashlib
import html
import json
import os
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).parent
e = html.escape
CACHE = HERE / "releases.json"  # written by sync.py from GitHub Releases; tests point it elsewhere


def mb(n):
    return f"{n / 1048576:.1f} MB"


def day(iso):
    d = datetime.date.fromisoformat(iso)
    return f"{d.day} {d:%b %Y}"


def slug(text):
    return "".join(c if c.isalnum() else "-" for c in text.lower())


def load(site):
    apps = json.loads((HERE / "apps.json").read_text("utf-8"))
    found = json.loads(CACHE.read_text("utf-8")) if CACHE.exists() else {}
    for app in apps:
        app.update(found.get(app["name"], {}))
        for d in app["downloads"]:
            if "url" in d:  # on GitHub Releases: its size and SHA-256 are in apps.json (GitHub shows the same digest)
                continue
            path = site / "dl" / d["file"]
            if not path.is_file():
                raise SystemExit(f"missing download: {path}")
            d["bytes"] = path.stat().st_size
            d["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    return apps


def icon(a, size):
    return f'<img class="icon" src="{e(a["icon"], quote=True)}" width="{size}" height="{size}" alt="">'


def download(a, d):
    return f"""          <li>
            <div class="file">
              <span class="label">{e(d['label'])} <span class="mono">{e(d['version'])}</span></span>
              <span class="req">{e(d['requires'])} · {mb(d['bytes'])}</span>
            </div>
            <a class="btn" href="{e(d.get('url') or 'dl/' + d['file'], quote=True)}" aria-label="Download {e(a['name'])}: {e(d['label'])} {e(d['version'])}">Download</a>
            <details class="sum"><summary>SHA-256</summary><code>{d['sha256']}</code></details>
          </li>"""


def card(a):
    versions = "".join(
        f'<li><a href="{e(a["source"], quote=True)}/releases/tag/{e(h.get("tag") or "v" + h["version"], quote=True)}">{e(h["version"])}</a> <span>{day(h["date"])}</span></li>' for h in a["history"]
    )
    older = f'\n        <details class="more"><summary>Older versions</summary><ul class="versions">{versions}</ul></details>' if versions else ""
    return f"""    <article class="app" data-p="{' '.join(slug(p) for p in a['platforms'])}" aria-labelledby="{slug(a['name'])}">
      <div class="head">
        {icon(a, 64)}
        <div>
          <h3 id="{slug(a['name'])}">{e(a['name'])}</h3>
          <p class="tag">{e(a['tagline'])}</p>
        </div>
        <p class="ver"><span class="pill">Latest</span> <span class="mono">{e(a['version'])}</span></p>
      </div>
      <p class="text">{e(a['text'])}</p>
      <p class="facts">{' '.join(f'<span class="chip">{e(p)}</span>' for p in a['platforms'])} <span>Released {day(a['released'])}</span></p>
      <ul class="files">
{chr(10).join(download(a, d) for d in a['downloads'])}
      </ul>
      <details class="more"><summary>What's new in {e(a['version'])}</summary><ul class="notes">{''.join(f'<li>{e(n)}</li>' for n in a['notes'])}</ul></details>{older}
      <p class="src"><a href="{e(a['source'], quote=True)}">Source on GitHub</a> <a href="{e(a['source'], quote=True)}/releases">All releases</a></p>
    </article>"""


def page(apps):
    platforms = sorted({p for a in apps for p in a["platforms"]})
    chips = '<input type="radio" name="p" id="p-all" checked><label for="p-all">All</label>' + "".join(
        f'<input type="radio" name="p" id="p-{slug(p)}"><label for="p-{slug(p)}">{e(p)}</label>' for p in platforms
    )
    css = "".join(f"body:has(#p-{slug(p)}:checked) .app:not([data-p~=\"{slug(p)}\"]) {{ display: none; }}\n" for p in platforms)
    latest = "".join(
        f'<li><a href="#{slug(a["name"])}">{icon(a, 28)}<span class="n">{e(a["name"])}</span></a><span class="mono">{e(a["version"])}</span><span class="when">{day(a["released"])}</span></li>'
        for a in sorted(apps, key=lambda a: a["released"], reverse=True)
    )
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="color-scheme" content="dark">
  <title>Apps by Archit Jain</title>
  <link rel="icon" href="data:,">
  <link rel="stylesheet" href="style.css">
  <style>
{css}  </style>
</head>
<body>
  <header class="bar">
    <a class="brand" href="./">Archit Jain <span>Apps</span></a>
    <a href="https://github.com/Archit-Jain05">GitHub</a>
  </header>
  <main>
    <section class="hero">
      <div>
        <h1>Apps for your phone and PC</h1>
        <p class="lead">Download the latest builds, read what changed in each release, and check the file before you install it.</p>
        <div class="filter" role="radiogroup" aria-label="Show apps for">{chips}</div>
      </div>
      <aside aria-labelledby="latest">
        <h2 id="latest">Latest releases</h2>
        <ul class="latest">{latest}</ul>
      </aside>
    </section>
    <section class="grid" aria-label="Apps">
{chr(10).join(card(a) for a in apps)}
    </section>
    <section class="guide" aria-labelledby="installing">
      <h2 id="installing">Installing</h2>
      <div class="cols">
        <div>
          <h3>Android</h3>
          <ol>
            <li>Download the .apk on your phone.</li>
            <li>Open it. Android asks once to let your browser install apps; allow it.</li>
            <li>Tap Install.</li>
          </ol>
        </div>
        <div>
          <h3>Windows</h3>
          <ol>
            <li>Download the installer and run it. It asks for administrator.</li>
            <li>The installers aren't code-signed, so Windows says "Windows protected your PC".</li>
            <li>Choose More info, then Run anyway.</li>
          </ol>
        </div>
        <div>
          <h3>Rainmeter</h3>
          <ol>
            <li>Install Rainmeter first.</li>
            <li>Download the .rmskin file.</li>
            <li>Double-click it and choose Install.</li>
          </ol>
        </div>
      </div>
    </section>
    <section class="guide" aria-labelledby="verify">
      <h2 id="verify">Check a download</h2>
      <p class="text">Every file lists its SHA-256 under its Download button. After downloading, compute the file's hash and compare: <code class="inline">certutil -hashfile file SHA256</code> on Windows, <code class="inline">sha256sum file</code> on Linux or macOS. If they differ, don't install it.</p>
    </section>
  </main>
  <footer>
    <p>No accounts and no analytics on this page. The files are served from my home server; older versions are on GitHub.</p>
  </footer>
</body>
</html>
"""


def stamped(site, src):
    """A picture's address with a mark of its contents: browsers keep pictures for hours, so a changed one needs a new address."""
    f = Path(site) / src
    return f"{src}?v={hashlib.md5(f.read_bytes()).hexdigest()[:8]}" if f.is_file() else src


def write_data(site):
    """data.json for the single-page site (ui/): the apps with sizes and checksums filled in."""
    apps = load(Path(site))
    for a in apps:
        for k in ("icon", "cover"):
            if a.get(k):
                a[k] = stamped(site, a[k])
        a["cards"] = [stamped(site, c) for c in a.get("cards", [])]
        for s in a.get("screens", []):
            s["src"] = stamped(site, s["src"])
    out = Path(site) / "data.json"
    tmp = out.with_suffix(f".{os.getpid()}.tmp")   # its own, so two runs at once don't take each other's file
    tmp.write_text(json.dumps(apps, indent=1, ensure_ascii=False), "utf-8", newline="\n")
    tmp.replace(out)
    print(f"{out}: {len(apps)} apps")


def main(site):
    site = Path(site)
    apps = load(site)
    (site / "index.html").write_text(page(apps), "utf-8", newline="\n")
    for name in ("style.css", "fonts", "icons"):
        src, dest = HERE / name, site / name
        shutil.copytree(src, dest, dirs_exist_ok=True) if src.is_dir() else shutil.copy(src, dest)
    print(f"{site / 'index.html'}: {len(apps)} apps, {sum(len(a['downloads']) for a in apps)} downloads")


if __name__ == "__main__":
    write_data(sys.argv[2]) if sys.argv[1] == "--data" else main(sys.argv[1])
