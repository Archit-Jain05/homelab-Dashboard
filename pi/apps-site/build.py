"""Builds the apps download page.   python build.py <site folder>

The site folder holds the downloads in dl/. This writes index.html and copies style.css, fonts/ and icons/ beside them.
apps.json is the list; each file's size and SHA-256 are read from the file itself, so the page can't drift from what is
served. To release a new version: put the new file in dl/, change its name and version in apps.json, build, deploy.sh."""
import hashlib
import html
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).parent
e = html.escape


def mb(n):
    return f"{n / 1048576:.1f} MB"


def load(site):
    apps = json.loads((HERE / "apps.json").read_text("utf-8"))
    for app in apps:
        for d in app["downloads"]:
            path = site / "dl" / d["file"]
            if not path.is_file():
                raise SystemExit(f"missing download: {path}")
            d["bytes"] = path.stat().st_size
            d["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
    return apps


def download(d):
    return f"""        <div class="get">
          <a class="btn" href="dl/{e(d['file'], quote=True)}" download>{e(d['label'])}</a>
          <p class="meta">{e(d['version'])} · {mb(d['bytes'])}</p>
          <details><summary>Checksum</summary><p class="meta">SHA-256 of {e(d['file'])}</p><code>{d['sha256']}</code></details>
        </div>"""


def row(a):
    return f"""    <section class="app" aria-labelledby="{e(a['name'].lower())}">
      <div class="id">
        <img class="icon" src="{e(a['icon'], quote=True)}" width="72" height="72" alt="">
        <div>
          <h2 id="{e(a['name'].lower())}">{e(a['name'])}</h2>
          <p class="text">{e(a['text'])}</p>
          <p><a class="link" href="{e(a['source'], quote=True)}">Source on GitHub</a></p>
        </div>
      </div>
      <div class="dl">
{chr(10).join(download(d) for d in a['downloads'])}
      </div>
    </section>"""


def page(apps):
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
</head>
<body>
  <main class="wrap">
    <header>
      <h1>Apps</h1>
      <p class="lead">Apps by Archit Jain for the phone and the PC. Pick a download below.</p>
    </header>
{chr(10).join(row(a) for a in apps)}
    <section class="notes" aria-labelledby="installing">
      <h2 id="installing">Installing</h2>
      <div>
        <h3>Android</h3>
        <p>Open the file from your downloads. Android asks once to let your browser install apps; allow it, then go back and install.</p>
      </div>
      <div>
        <h3>Windows</h3>
        <p>The installers aren't code-signed, so Windows says "Windows protected your PC". Choose More info, then Run anyway.</p>
      </div>
      <div>
        <h3>Rainmeter</h3>
        <p>Open the .rmskin file with Rainmeter installed, and its installer does the rest.</p>
      </div>
      <p class="check">To check a download, compare its SHA-256 with the one under Checksum: <code>certutil -hashfile file SHA256</code> on Windows, <code>sha256sum file</code> elsewhere.</p>
    </section>
  </main>
</body>
</html>
"""


def main(site):
    site = Path(site)
    apps = load(site)
    (site / "index.html").write_text(page(apps), "utf-8", newline="\n")
    for name in ("style.css", "fonts", "icons"):
        src, dest = HERE / name, site / name
        shutil.copytree(src, dest, dirs_exist_ok=True) if src.is_dir() else shutil.copy(src, dest)
    print(f"{site / 'index.html'}: {len(apps)} apps, {sum(len(a['downloads']) for a in apps)} downloads")


if __name__ == "__main__":
    main(sys.argv[1])
