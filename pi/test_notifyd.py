"""Run: python3 -m unittest test_notifyd   (no root, no network; needs python3-cryptography)."""
import base64, json, os, tempfile, unittest
from unittest import mock

import notifyd

NOW = 1_800_000_000


def app(i="n8n", state="running", **k):
    return {"id": i, "name": i.title(), "state": state, "containers": [{"name": i, "state": state}], "byHand": False, **k}


def snap(**k):
    return {"bootId": "b1", "uptimeS": 90000, "apps": [app()], "services": [{"name": "smbd", "active": True}], "tempC": 50, "freeMb": 1200, "diskUsedPct": 7, "diskErrors": 0,
            "issues": [], "backup": {"at": NOW - 3600, "ok": True, "running": False}, "heal": None, "claudeHi": {"accounts": [{"number": 1, "label": "x@y", "lastAt": NOW - 900, "lastOk": True}]}, "alerts": [], **k}


class Detect(unittest.TestCase):
    def setUp(self):
        self.st, self.now = {}, NOW
        self.assertEqual(self.read(), [])   # the first reading of a healthy Pi that has been up for days says nothing

    def read(self, n=1, **k):
        out = []
        for _ in range(n):
            self.now += 30
            out += notifyd.detect(self.st, snap(**k), self.now)
            self.st = json.loads(json.dumps(self.st))   # as it comes back from the disk
        return out

    def titles(self, n=1, **k):
        return [e["title"] for e in self.read(n, **k)]

    def test_an_app_down_is_told_once_and_again_when_back(self):
        self.assertEqual(self.titles(4, apps=[app(state="stopped")]), [])           # could be an update or a restart
        self.assertEqual(self.titles(20, apps=[app(state="stopped")]), ["N8N is down"])
        back = self.read()
        self.assertEqual([(e["title"], e["level"], e["tag"]) for e in back], [("N8N is running again", "ok", "app:n8n")])
        self.assertIn("min", back[0]["text"])
        self.assertEqual(self.titles(5), [])

    def test_a_short_blip_says_nothing(self):
        self.assertEqual(self.titles(3, apps=[app(state="unhealthy")]) + self.titles(3), [])

    def test_stopped_by_hand_is_not_a_fault_even_after_the_helper_restarts(self):
        self.assertEqual(self.titles(8, apps=[app(state="stopped", byHand=True)]), [])
        self.assertEqual(self.titles(8, apps=[app(state="stopped")]), [])
        self.read()
        self.assertEqual(self.titles(8, apps=[app(state="stopped")]), ["N8N is down"])   # it ran again since: a new fault

    def test_an_app_whose_containers_are_gone(self):
        self.read(apps=[app(), app("nextcloud")])
        self.assertEqual(self.titles(20), ["Nextcloud has disappeared"])

    def test_docker_down_is_one_alert_not_one_per_app(self):
        self.assertEqual(self.titles(20, apps=[]), ["Docker is not answering"])
        self.assertEqual(self.titles(), ["Docker is answering again"])

    def test_a_start_is_told_and_apps_get_time_to_come_up(self):
        e = self.read(bootId="b2", uptimeS=60, apps=[app(state="stopped")])
        self.assertEqual([x["title"] for x in e], ["Server started"])
        self.assertEqual(e[0]["at"], self.now - 60)
        self.assertEqual(self.titles(10, bootId="b2", uptimeS=400, apps=[app(state="stopped")]), [])
        self.assertEqual(self.titles(5, bootId="b2", uptimeS=800, apps=[app(state="stopped")]), ["N8N is down"])

    def test_heat_needs_five_minutes_and_cools_with_a_margin(self):
        self.assertEqual(self.titles(9, tempC=72), [])
        self.assertEqual(self.titles(5, tempC=72), ["The Pi is overheating"])
        self.assertEqual(self.titles(5, tempC=66), [])
        self.assertEqual(self.titles(tempC=55), ["The Pi has cooled down"])

    def test_disk_errors_space_and_the_watchers(self):
        self.assertEqual(self.titles(3, diskErrors=2), ["Disk errors"])
        self.assertEqual(self.titles(3, diskErrors=2, diskUsedPct=93), ["The disk is nearly full"])
        weak = [{"source": "disk", "text": "undervoltage detected (power supply too weak)"}]
        e = self.read(3, diskErrors=2, diskUsedPct=93, issues=weak)
        self.assertEqual([(x["type"], x["text"]) for x in e], [("disk", "Undervoltage detected (power supply too weak).")])
        self.assertEqual(self.titles(diskErrors=2, diskUsedPct=93), ["The Pi's own checks are clear again"])

    def test_backup_results_and_a_missing_one(self):
        self.assertEqual(self.titles(2, backup={"at": NOW, "ok": True, "running": False}), ["Backup finished"])
        self.assertEqual(self.titles(2, backup={"at": NOW + 9, "ok": False, "running": False}), ["Backup failed"])
        self.now += 31 * 3600
        self.assertEqual(self.titles(5, backup={"at": NOW + 9, "ok": False, "running": False}), ["No backup for over a day"])

    def test_self_repair_and_a_failed_hi(self):
        self.assertEqual(self.titles(2, heal={"at": NOW, "summary": "", "actions": ["n8n: started"], "problems": []}), ["The Pi repaired itself"])
        self.assertEqual(self.titles(2, heal={"at": NOW + 5, "summary": "", "actions": [], "problems": ["x: failed"]}), ["Self-repair needs you"])
        e = self.read(2, heal={"at": NOW + 5, "summary": "", "actions": [], "problems": ["x"]}, claudeHi={"accounts": [{"number": 1, "label": "x@y", "lastAt": NOW, "lastOk": False}]})
        self.assertEqual([x["title"] for x in e], ["Claude hi failed for account 1"])
        self.assertNotIn("x@y", json.dumps(e))

    def test_the_older_watchers_come_through_once(self):
        old = [{"text": "Restart watch: loop n8n", "at": NOW + 100, "attention": True}]
        self.assertEqual([(e["type"], e["title"]) for e in self.read(5, alerts=old)], [("apps", "Restart watch: loop n8n")])


class Sending(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory(); self.addCleanup(self.dir.cleanup)
        for name, value in (("WATCH_URL", "https://watch.test"), ("WATCH_KEY", "k" * 64)):
            p = mock.patch.object(notifyd, name, value); p.start(); self.addCleanup(p.stop)
        self.sent, self.answer, self.fail, self.t, self.snap = [], {"now": 0, "was": "up", "downS": 0}, False, NOW, snap()
        self.n = self.make()

    def make(self):
        return notifyd.Notifier(self.dir.name, post=self.post, read=lambda _: self.snap, clock=lambda: self.t)

    def post(self, path, body):
        if self.fail:
            raise OSError("no network")
        self.sent.append((path, body))
        return self.answer

    def opened(self):
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        raw = [base64.b64decode(b["blob"]) for p, b in self.sent if p == "/push"]
        return [json.loads(AESGCM(base64.b64decode(self.n.data["key"])).decrypt(r[:12], r[12:], None)) for r in raw]

    def test_texts_leave_sealed_and_open_with_the_phone_key(self):
        self.n.handle("login", "Chrome on Windows")
        self.n.send()
        self.assertNotIn("Chrome", json.dumps(self.sent))
        self.assertEqual(self.opened()[0]["text"], "Chrome on Windows signed in to the dashboard.")
        self.assertFalse(self.sent[0][1]["urgent"])

    def test_nothing_is_lost_without_a_network_or_over_a_restart(self):
        self.fail = True
        self.n.handle("login", "a phone")
        with self.assertRaises(OSError):
            self.n.send()
        key, self.fail, self.n = self.n.data["key"], False, self.make()
        self.assertEqual(self.n.data["key"], key)   # the phones still hold this one
        self.n.send(); self.n.send()
        self.assertEqual([e["title"] for e in self.opened()], ["New sign-in"])

    def test_a_switched_off_kind_stays_in_the_history_only(self):
        self.n.handle("set", "security=off")
        self.n.handle("login", "a phone"); self.n.send()
        self.assertEqual(self.sent, [])
        self.assertEqual(len(self.n.handle("events")["events"]), 1)
        self.assertFalse(next(t for t in self.n.handle("info")["types"] if t["id"] == "security")["on"])
        self.n.handle("set", "offline=off"); self.n.beat()
        self.assertEqual(self.sent[-1], ("/beat", {"state": "up", "muted": True}))   # offline alerts are sent by the watcher
        for bad in ("nope=off", "security=maybe", None):
            with self.assertRaises(ValueError):
                self.n.handle("set", bad)

    def test_clearing_alerts_keeps_them_in_the_history_and_over_a_restart(self):
        self.n.handle("login", "a phone")
        self.assertEqual(self.n.handle("events")["cleared"], 0)
        self.t += 60
        self.assertEqual(self.n.handle("clear"), {})
        self.n = self.make()
        got = self.n.handle("events")
        self.assertEqual((got["cleared"], len(got["events"])), (self.t, 1))

    def test_back_after_an_outage_is_one_notification(self):
        self.answer = {"now": 0, "was": "offline", "downS": 1200}
        self.n.look(); self.n.beat()
        self.assertEqual([(e["title"], e["text"]) for e in self.n.data["events"]], [("Server is back online", "It was unreachable for 20 min. The Pi itself kept running.")])
        self.n.data["events"].clear()
        self.snap = snap(bootId="b2", uptimeS=70)
        self.n.look(); self.n.beat()
        self.assertEqual([e["title"] for e in self.n.data["events"]], ["Server started"])
        self.assertIn("unreachable for 20 min", self.n.data["events"][0]["text"])
        self.n.send()
        self.assertIn("unreachable for 20 min", self.opened()[-1]["text"])

    def test_shutting_down_tells_the_phone_and_the_watcher_even_if_one_fails(self):
        self.n.handle("leaving", "shutdown")
        self.assertEqual([p for p, _ in self.sent], ["/push", "/beat"])
        self.assertEqual(self.sent[1][1]["state"], "shutdown")
        self.fail = True
        self.assertEqual(self.n.handle("leaving", "reboot"), {})
        self.snap = snap(bootId="b2", uptimeS=70); self.n.look()
        self.assertIn("Restarted from the dashboard", self.n.data["events"][0]["text"])

    def test_an_old_clock_after_a_boot_is_waited_out(self):
        self.assertTrue(self.n.clock_ok()); self.n.save()
        self.t = NOW - 150 * 86400
        n = self.make()
        self.assertFalse(n.clock_ok())
        self.t = NOW + 60
        self.assertTrue(n.clock_ok())

    def test_a_dead_disk_is_told_once_and_stops_nothing(self):
        path, self.n.path = self.n.path, os.path.join(self.dir.name, "gone", "state.json")
        for _ in range(3):
            self.t += 30
            self.n.look()
        self.n.send()
        self.assertEqual([e["title"] for e in self.opened()], ["The Pi can't write to its disk"])
        self.n.beat()
        self.assertEqual(self.sent[-1][0], "/beat")
        self.n.path = path
        self.n.look()
        self.assertTrue(os.path.exists(path))

    def test_a_new_password_means_a_new_key(self):
        old = self.n.data["key"]
        self.n.handle("rekey")
        self.assertNotEqual(self.n.data["key"], old)
        self.assertEqual(self.make().data["key"], self.n.data["key"])

    def test_a_stuck_helper_is_told_and_its_return(self):
        self.n.read = mock.Mock(side_effect=OSError("stuck"))
        for _ in range(12):
            self.n.look()
        self.n.read = lambda _: self.snap
        self.n.look()
        self.assertEqual([e["title"] for e in self.n.data["events"]], ["Server is responding again", "Server is not responding properly"])

    def test_the_topic_is_secret_and_fixed(self):
        self.assertEqual(notifyd.topic("k" * 64), "h" + __import__("hashlib").sha256(b"topic:" + b"k" * 64).hexdigest()[:40])
        self.assertEqual(notifyd.topic(""), "")


if __name__ == "__main__":
    unittest.main()
