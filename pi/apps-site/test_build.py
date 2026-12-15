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
                (self.site / "dl" / d["file"]).write_bytes(d["file"].encode() * 1000)

    def tearDown(self):
        self.tmp.cleanup()

    def test_every_download_is_listed_with_its_real_size_and_checksum(self):
        build.main(self.site)
        page = (self.site / "index.html").read_text("utf-8")
        for app in json.loads((build.HERE / "apps.json").read_text("utf-8")):
            for d in app["downloads"]:
                data = (self.site / "dl" / d["file"]).read_bytes()
                self.assertIn(hashlib.sha256(data).hexdigest(), page)
                self.assertIn(f'href="dl/{d["file"]}"', page)
                self.assertIn(build.mb(len(data)), page)

    def test_a_missing_file_stops_the_build_instead_of_publishing_a_dead_link(self):
        next((self.site / "dl").iterdir()).unlink()
        with self.assertRaises(SystemExit):
            build.main(self.site)

    def test_text_is_escaped(self):
        self.assertEqual(build.e("<script>"), "&lt;script&gt;")
        self.assertNotIn("<script", build.page([{"name": "<x>", "icon": "i.png", "text": "<script>", "source": "https://github.com/a/b", "downloads": []}]))

    def test_the_page_calls_no_site_but_github(self):
        build.main(self.site)
        hosts = set(re.findall(r"https?://([^/\"'\s)]+)", (self.site / "index.html").read_text("utf-8") + (build.HERE / "style.css").read_text("utf-8")))
        self.assertEqual(hosts, {"github.com"})


if __name__ == "__main__":
    unittest.main()
