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
        cache, build.CACHE = build.CACHE, self.site / "no-releases.json"   # this PC's own release cache must not leak in
        self.addCleanup(setattr, build, "CACHE", cache)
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

    def test_the_data_file_the_page_reads_has_every_app_with_checksums(self):
        build.write_data(self.site)
        data = json.loads((self.site / "data.json").read_text("utf-8"))
        self.assertEqual([a["slug"] for a in data], [a["slug"] for a in json.loads((build.HERE / "apps.json").read_text("utf-8"))])
        for d in (d for a in data for d in a["downloads"]):
            self.assertRegex(d["sha256"], "^[0-9a-f]{64}$")
        self.assertFalse((self.site / "index.html").exists())   # the data never overwrites the page

    def test_a_changed_picture_gets_a_new_address(self):
        src = json.loads((build.HERE / "apps.json").read_text("utf-8"))[0]["icon"]
        pic = self.site / src
        pic.parent.mkdir()
        seen = []
        for body in (b"old", b"old", b"new"):
            pic.write_bytes(body)
            build.write_data(self.site)
            seen.append(json.loads((self.site / "data.json").read_text("utf-8"))[0]["icon"])
        self.assertEqual(seen[0], seen[1])
        self.assertNotEqual(seen[1], seen[2])
        self.assertTrue(seen[2].startswith(src + "?v="))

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


class Sync(unittest.TestCase):
    """sync.py and hook.py: GitHub's releases become page data; only a correctly signed request is believed."""
    APP = {"name": "X", "repo": "o/x", "notes": ["old"], "assets": [
        {"label": "App", "platform": "Android", "requires": "Phone", "match": r"^X-(\d[\d.]*)\.apk$"}]}
    SHA = "a" * 64

    def release(self, tag, digest="sha256:" + "a" * 64, body=None, **kw):
        body = body or f"- New thing\n- X-{tag.lstrip('v')}.apk: the app"
        return {"tag_name": tag, "draft": False, "prerelease": False, "published_at": "2026-12-20T10:00:00Z", "body": body,
                "assets": [{"name": f"X-{tag.lstrip('v')}.apk", "digest": digest, "size": 5,
                            "browser_download_url": f"https://github.com/o/x/releases/download/{tag}/X-{tag.lstrip('v')}.apk"}], **kw}

    def test_latest_release_becomes_version_notes_file_and_history(self):
        import sync
        got = sync.entry(self.APP, [self.release("v2.0.0"), self.release("v1.9.0"), self.release("v3.0.0-rc", prerelease=True)])
        self.assertEqual((got["version"], got["released"], got["notes"]), ("2.0.0", "2026-12-20", ["New thing"]))
        self.assertEqual(got["downloads"][0]["sha256"], self.SHA)
        self.assertEqual([(h["version"], h["tag"], h["date"], h["notes"], [d["file"] for d in h["downloads"]]) for h in got["history"]],
                         [("1.9.0", "v1.9.0", "2026-12-20", ["New thing"], ["X-1.9.0.apk"])])

    def test_a_file_the_newest_release_lacks_comes_from_the_last_release_that_had_it(self):
        import sync
        app = {**self.APP, "assets": self.APP["assets"] + [{"label": "PC", "platform": "Windows", "requires": "PC", "match": r"^X-Desk-(\d[\d.]*)\.exe$"}]}
        older = self.release("v1.9.0")
        older["assets"].append({"name": "X-Desk-1.9.0.exe", "digest": "sha256:" + "b" * 64, "size": 7, "browser_download_url": "https://github.com/o/x/releases/download/v1.9.0/X-Desk-1.9.0.exe"})
        got = sync.entry(app, [self.release("v2.0.0"), older])
        self.assertEqual([(d["platform"], d["version"]) for d in got["downloads"]], [("Android", "2.0.0"), ("Windows", "1.9.0")])

    def test_a_file_without_a_digest_is_not_published_yet(self):
        import sync
        self.assertIsNone(sync.entry(self.APP, [self.release("v2.0.0", digest="")]))
        self.assertIsNone(sync.entry(self.APP, []))

    def test_only_a_correctly_signed_request_passes(self):
        import hashlib, hmac, hook
        sig = "sha256=" + hmac.new(b"s" * 40, b"{}", hashlib.sha256).hexdigest()
        self.assertTrue(hook.valid(b"s" * 40, b"{}", sig))
        self.assertFalse(hook.valid(b"s" * 40, b"{ }", sig))
        self.assertFalse(hook.valid(b"s" * 40, b"{}", None))

    def test_the_boot_check_only_rebuilds_when_a_release_is_new(self):
        import sync
        sync.CACHE = Path(tempfile.mkdtemp()) / "r.json"
        feed = {"o/x": [self.release("v2.0.0")]}
        run = lambda: sync.sync(lambda r: feed[r], [self.APP])
        self.assertEqual(run(), (True, False))     # first run: new
        self.assertEqual(run(), (False, False))    # same release: nothing to do
        feed["o/x"].insert(0, self.release("v2.1.0"))
        self.assertEqual(run(), (True, False))     # released while the Pi was off
        def offline(_):
            raise OSError("offline")
        self.assertEqual(sync.sync(offline, [self.APP]), (False, True))   # no network yet: tell cron to retry
