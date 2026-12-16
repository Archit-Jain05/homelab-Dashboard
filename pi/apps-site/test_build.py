"""Checks the apps page build:  python -m unittest test_build   (from pi/apps-site)"""
import hashlib
import json
import re
import tempfile
import unittest
from pathlib import Path

import build


class Build(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.site = Path(self.tmp.name)
        (self.site / "dl").mkdir()
        for app in json.loads((build.HERE / "apps.json").read_text("utf-8")):
            for d in app["downloads"]:
                if "url" not in d:
                    (self.site / "dl" / d["file"]).write_bytes(d["file"].encode() * 1000)

    def tearDown(self):
        self.tmp.cleanup()

    def test_every_download_is_listed_with_its_real_size_and_checksum(self):
        build.main(self.site)
        page = (self.site / "index.html").read_text("utf-8")
        for app in json.loads((build.HERE / "apps.json").read_text("utf-8")):
            for d in app["downloads"]:
                if "url" in d:
                    self.assertIn(d["sha256"], page)
                    self.assertIn(f'href="{d["url"]}"', page)
                    self.assertIn(build.mb(d["bytes"]), page)
                    continue
                data = (self.site / "dl" / d["file"]).read_bytes()
                self.assertIn(hashlib.sha256(data).hexdigest(), page)
                self.assertIn(f'href="dl/{d["file"]}"', page)
                self.assertIn(build.mb(len(data)), page)

    def test_a_missing_file_stops_the_build_instead_of_publishing_a_dead_link(self):
        next((self.site / "dl").iterdir()).unlink()  # only Homelab is hosted here
        with self.assertRaises(SystemExit):
            build.main(self.site)

    def test_text_is_escaped(self):
        self.assertEqual(build.e("<script>"), "&lt;script&gt;")
        evil = {"name": "<x>", "tagline": "<b>", "text": "<script>", "icon": "i.png", "platforms": ["<p>"], "version": "1", "released": "2026-01-02",
                "notes": ["<img onerror=x>"], "source": "https://github.com/a/b", "downloads": [], "history": [{"version": "0.<1", "date": "2026-01-01"}]}
        out = build.page([evil])
        for raw in ("<script", "<img onerror", "<b>", "<x>"):
            self.assertNotIn(raw, out)

    def test_each_app_shows_its_notes_dates_and_older_versions(self):
        build.main(self.site)
        page = (self.site / "index.html").read_text("utf-8")
        for app in json.loads((build.HERE / "apps.json").read_text("utf-8")):
            self.assertIn(build.day(app["released"]), page)
            self.assertIn(build.e(app["notes"][0]), page)
            for h in app["history"]:
                self.assertIn(f'releases/tag/v{h["version"]}', page)

    def test_the_page_calls_no_site_but_github(self):
        build.main(self.site)
        hosts = set(re.findall(r"https?://([^/\"'\s)]+)", (self.site / "index.html").read_text("utf-8") + (build.HERE / "style.css").read_text("utf-8")))
        self.assertEqual(hosts, {"github.com"})


if __name__ == "__main__":
    unittest.main()
