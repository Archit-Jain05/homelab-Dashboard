import contextlib, importlib.util, io, os, tempfile, types, unittest
from unittest import mock

import yaml

spec = importlib.util.spec_from_file_location("clean_stop", os.path.join(os.path.dirname(os.path.abspath(__file__)), "clean-stop.py"))
cs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cs)

CLOUD = """# nextcloud: plain Docker Compose
name: nextcloud
services:
  db:   # the database
    image: postgres:14
    environment:
      PASSWORD: "a: b # c"
      cron:
  cron-1:
    image: nextcloud:31
    entrypoint: /cron.sh
  web:
    image: nextcloud:31
    stop_grace_period: 2m
networks:
  db:
    driver: bridge
"""


class CleanStop(unittest.TestCase):
    def test_only_the_missing_lines_are_added(self):
        new = cs.add(CLOUD, "nextcloud")
        s = yaml.safe_load(new)["services"]
        self.assertEqual((s["db"]["stop_grace_period"], s["web"]["stop_grace_period"]), ("60s", "2m"))
        self.assertEqual((s["cron-1"]["init"], s["cron-1"]["stop_signal"], "init" in s["db"]), (True, "SIGTERM", False))
        self.assertEqual([l for l in new.splitlines() if l not in CLOUD.splitlines()], ["    stop_grace_period: 60s"] * 2 + ["    init: true", "    stop_signal: SIGTERM"])
        self.assertEqual(cs.add(new, "nextcloud"), new)
        self.assertIn("init: true", cs.add("services:\n  moneymind:\n    build: .\n", "moneymind"))

    def test_a_file_it_cannot_place_lines_in_is_refused(self):
        for text in ("services: {a: {image: x}}\n", "services:\n  a: {image: x}\n"):
            with self.assertRaises((ValueError, KeyError)):
                cs.add(text, "a")

    def run_it(self, apply, running="", refuse=False):
        calls = []
        def compose(folder, *args):
            calls.append((os.path.basename(folder), *args))
            return types.SimpleNamespace(stdout=running if args[0] == "ps" else "", stderr="no", returncode=int(refuse and args[0] != "ps"))
        with tempfile.TemporaryDirectory() as d, mock.patch.object(cs, "FOLDERS", [f"{d}/*"]), mock.patch.object(cs, "compose", compose), contextlib.redirect_stdout(io.StringIO()):
            for app in ("cloud", "tailscale"):
                os.mkdir(f"{d}/{app}")
                with open(f"{d}/{app}/compose.yaml", "w") as f: f.write(CLOUD)
                os.chmod(f"{d}/{app}/compose.yaml", 0o600)
            code = cs.main(apply)
            read = lambda app: cs.content(f"{d}/{app}/compose.yaml")
            self.assertEqual((read("tailscale"), os.stat(f"{d}/cloud/compose.yaml").st_mode & 0o777), (CLOUD, 0o600))
            return code, read("cloud") != CLOUD, sorted(os.listdir(f"{d}/cloud")), [c for c in calls if c[1] != "ps"]

    def test_it_shows_first_and_keeps_a_stopped_app_stopped(self):
        self.assertEqual(self.run_it(False), (0, False, ["compose.yaml"], []))
        self.assertEqual(self.run_it(True), (0, True, ["compose.yaml", cs.KEPT], [("cloud", "create", "--pull", "never", "--no-build")]))
        self.assertEqual(self.run_it(True, running="abc")[3], [("cloud", "up", "-d", "--pull", "never", "--no-build", "-t", "60")])

    def test_a_refusal_puts_the_file_back(self):
        self.assertEqual(self.run_it(True, refuse=True)[:2], (1, False))


if __name__ == "__main__":
    unittest.main()
