"""Run: python3 -m unittest test_helper   (no root, no docker)."""
import os, tempfile, unittest
from unittest import mock

import helper


def c(name, project, status="running", health=None):
    state = {"Status": status}
    if health:
        state["Health"] = {"Status": health}
    return {"Id": name, "Name": "/" + name, "State": state, "Config": {"Labels": {"com.docker.compose.project": project}}}


class Apps(unittest.TestCase):
    def test_groups_by_project_and_sums_memory(self):
        apps = helper.group_apps([c("a", "n8n"), c("b", "big-bear-immich"), c("d", "big-bear-immich")], mem=lambda _: 10)
        self.assertEqual([a["name"] for a in apps], ["Immich", "n8n"])
        self.assertEqual(apps[0]["memMb"], 20)

    def test_state(self):
        state = lambda cs: helper.group_apps(cs, mem=lambda _: 0)[0]["state"]
        self.assertEqual(state([c("a", "x")]), "running")
        self.assertEqual(state([c("a", "x", "exited")]), "stopped")
        self.assertEqual(state([c("a", "x"), c("b", "x", "exited")]), "unhealthy")
        self.assertEqual(state([c("a", "x", health="unhealthy")]), "unhealthy")
        self.assertEqual(state([c("a", "x", "restarting")]), "unhealthy")


class Actions(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.runner = lambda cmd, timeout=0: (self.calls.append(cmd), (0, "", ""))[1]
        p = mock.patch.object(helper, "containers", lambda: [c("t", "tailscale"), c("n", "n8n")])
        p.start(); self.addCleanup(p.stop)

    def refuse(self, action, target):
        with self.assertRaises(ValueError):
            helper.handle(action, target, self.runner)
        self.assertEqual(self.calls, [])

    def test_only_known_actions_and_targets(self):
        self.refuse("shell", "ls")
        self.refuse("app.restart", "nope")
        self.refuse("app.restart", "n8n; rm -rf /")
        self.refuse("app.restart", None)
        self.refuse("app.restart", ["n8n"])
        self.refuse("session.start", "../../etc")

    def test_tailscale_cannot_be_stopped(self):
        self.refuse("app.stop", "tailscale")
        self.refuse("app.restart", "tailscale")

    def test_restart_runs_compose_for_that_project_only(self):
        helper.handle("app.restart", "n8n", self.runner)
        self.assertEqual(self.calls, [["docker", "compose", "-p", "n8n", "restart"]])

    def test_failure_is_reported(self):
        with self.assertRaises(RuntimeError):
            helper.handle("backup.run", None, lambda cmd, timeout=0: (1, "", "boom"))


class Cache(unittest.TestCase):
    def test_a_reading_taken_during_an_action_is_not_kept(self):
        helper.cache.update(at=0.0, data=None, gen=0)
        def during_action():
            helper.cache["gen"] += 1  # an action finishes while this reading is being taken
            return {"n": 1}
        with mock.patch.object(helper, "snapshot", during_action):
            self.assertEqual(helper.cached_snapshot(), {"n": 1})
        self.assertEqual(helper.cache["at"], 0.0)  # not kept: the next call reads again
        with mock.patch.object(helper, "snapshot", lambda: {"n": 2}):
            self.assertEqual(helper.cached_snapshot(), {"n": 2})
        self.assertGreater(helper.cache["at"], 0.0)


class ClaudeHi(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.user = mock.patch.object(helper, "user_systemctl", lambda *a: (self.calls.append(("systemctl",) + a), (0, "", ""))[1])
        self.asuser = mock.patch.object(helper, "as_user", lambda cmd, content=None: (self.calls.append(("as_user", tuple(cmd), content)), (0, "", ""))[1])
        self.user.start(); self.asuser.start()

    def tearDown(self):
        self.user.stop(); self.asuser.stop()

    def test_send_now_only_starts_the_user_service(self):
        helper.handle("claude.hi")
        self.assertEqual(self.calls, [("systemctl", "start", "--no-block", "claude-hi.service")])

    def test_a_daily_time_writes_the_timer_as_the_user_and_enables_it(self):
        helper.handle("claude.schedule", "07:30")
        wrote = self.calls[0]
        self.assertEqual(wrote[:2], ("as_user", ("tee", helper.HI_TIMER)))
        self.assertIn("OnCalendar=*-*-* 07:30:00", wrote[2])
        self.assertIn(("systemctl", "enable", "--now", "claude-hi.timer"), self.calls)

    def test_off_removes_the_timer(self):
        helper.handle("claude.schedule", "off")
        self.assertIn(("systemctl", "disable", "--now", "claude-hi.timer"), self.calls)
        self.assertIn(("as_user", ("rm", "-f", helper.HI_TIMER), None), self.calls)

    def test_only_real_times(self):
        for bad in ("24:00", "7:30", "07:60", "07:30;rm", "", None, ["07:30"]):
            with self.assertRaises(ValueError):
                helper.handle("claude.schedule", bad)
        self.assertEqual(self.calls, [])

    def test_status_reads_the_timer_and_the_last_run(self):
        with tempfile.TemporaryDirectory() as d:
            timer, last = os.path.join(d, "t"), os.path.join(d, "l")
            open(timer, "w").write(helper.timer_unit("08:05"))
            open(last, "w").write("1800000000 ok 2/2\n")
            with mock.patch.object(helper, "HI_TIMER", timer), mock.patch.object(helper, "HI_STATE", last):
                self.assertEqual(helper.claude_hi(), {"at": "08:05", "lastAt": 1800000000, "lastOk": True, "lastText": "2/2", "running": False})
                open(last, "w").write("root:x:0:0 junk here\n")   # anything else in that file is ignored
                self.assertEqual(helper.claude_hi()["lastAt"], None)


class Readings(unittest.TestCase):
    def test_meminfo(self):
        self.assertEqual(helper.meminfo("MemTotal:  3867000 kB\nMemAvailable: 1024000 kB\n")["MemAvailable"], 1000)

    def test_alerts_are_recent_newest_first_and_survive_junk(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(f"{d}/pi-app-heal")
            for name, body in [("sent.immich-recovered", "1000\0\n"), ("sent.disk-fail", "2000"), ("sent.old", "1"), ("sent.junk", "x")]:
                open(f"{d}/pi-app-heal/{name}", "w").write(body)
            got = helper.alerts(f"{d}/pi-*/sent.*", now=14 * 86400 + 500)
        self.assertEqual([(a["at"], a["attention"]) for a in got], [(2000, True), (1000, False)])


if __name__ == "__main__":
    unittest.main()
