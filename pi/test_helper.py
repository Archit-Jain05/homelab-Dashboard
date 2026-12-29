"""Run: python3 -m unittest test_helper   (no root, no docker)."""
import json, os, tempfile, unittest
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


class Links(unittest.TestCase):
    CONF = """
    server { listen 127.0.0.1:8088 default_server; return 444; }
    server {
        listen 127.0.0.1:8088;
        server_name homelab.example.com;
        location = /api/login { limit_req zone=login burst=4 nodelay; proxy_pass http://100.64.0.9:80; }
        location / { proxy_pass http://100.64.0.9:80; }
    }
    server {
        listen 127.0.0.1:8088;
        server_name n8n.example.com;
        location / { proxy_pass http://127.0.0.1:5678; }
    }
    server {
        listen 127.0.0.1:8088;
        server_name photos.example.com;
        location / { proxy_pass http://127.0.0.1:2283; }
    }
"""

    def test_public_addresses_come_from_the_proxy(self):
        links = helper.public_links(self.CONF)
        self.assertEqual(links, {80: "https://homelab.example.com", 5678: "https://n8n.example.com", 2283: "https://photos.example.com"})

    def test_apps_get_their_address_or_none(self):
        apps = helper.group_apps([c("a", "n8n"), c("b", "big-bear-nextcloud")], mem=lambda _: 0, links=helper.public_links(self.CONF))
        self.assertEqual({a["id"]: a["url"] for a in apps}, {"n8n": "https://n8n.example.com", "big-bear-nextcloud": None})
        self.assertEqual(helper.public_links(""), {})


class Everything(unittest.TestCase):
    def test_every_container_is_listed_with_its_own_state(self):
        apps = helper.group_apps([c("immich-server", "big-bear-immich", health="unhealthy"), c("immich-redis", "big-bear-immich"), c("brave_montalcini", None, status="exited")], mem=lambda _: 10, links={})
        self.assertEqual([p["name"] + ":" + p["state"] for p in apps[0]["containers"]], ["immich-redis:running", "immich-server:unhealthy"])
        self.assertEqual((apps[0]["state"], apps[0]["memMb"]), ("unhealthy", 20))
        self.assertEqual((apps[1]["id"], apps[1]["state"], apps[1]["containers"]), ("brave_montalcini", "stopped", [{"name": "brave_montalcini", "state": "stopped", "memMb": 0}]))

    def test_a_stopped_container_is_stopped_whatever_its_last_health_check_said(self):
        apps = helper.group_apps([c("immich-server", "big-bear-immich", status="exited", health="unhealthy"), c("immich-redis", "big-bear-immich", status="exited")], mem=lambda _: 0, links={})
        self.assertEqual((apps[0]["state"], [p["state"] for p in apps[0]["containers"]]), ("stopped", ["stopped", "stopped"]))

    def test_live_sessions_only_while_their_process_runs(self):
        with tempfile.TemporaryDirectory() as d:
            def proc(pid, start, cgroup="/user.slice"):
                os.makedirs(f"{d}/proc/{pid}")
                for name, text in (("stat", f"{pid} (claude (x)) S " + " ".join(["0"] * 18) + f" {start} 0"), ("status", "Name: x\nVmRSS:\t  204800 kB\n"), ("cgroup", cgroup)):
                    with open(f"{d}/proc/{pid}/{name}", "w") as f: f.write(text)
            def session(pid, **kw):
                with open(f"{d}/{pid}.json", "w") as f: json.dump({"pid": pid, "procStart": "77", "startedAt": 1000 * pid, "cwd": "/home/archit", **kw}, f)
            proc(1, 77); session(1, name="Homelab scripts", status="busy")
            proc(2, 77, "0::/user.slice/claude-rc@Kira.service"); session(2, cwd=helper.REPOS + "/Kira/.claude/worktrees/x")
            proc(3, 99); session(3)      # the process number was reused
            session(4)                   # the process is gone
            with open(f"{d}/5.json", "w") as f: f.write("{half")
            live = helper.live_sessions(d, f"{d}/proc")
        self.assertEqual([(s["id"], s["name"], s["where"], s["busy"], s["managed"], s["memMb"]) for s in live],
                         [("2", "Kira", "Kira", False, True, 200), ("1", "Homelab scripts", "~", True, False, 200)])

    def chats(self, d):
        A, B, C, D, E = (f"{n}0000000-0000-4000-8000-000000000000" for n in "abcde")
        def chat(ident, *lines, folder="p", at=1000):
            os.makedirs(f"{d}/{folder}", exist_ok=True)
            path = f"{d}/{folder}/{ident}.jsonl"
            with open(path, "a") as f: f.write("".join(json.dumps(l, separators=(",", ":")) + "\n" for l in lines))
            os.utime(path, (at, at))
            return path
        said = lambda text, cwd=d, by="cli": {"type": "user", "message": {"role": "user", "content": text}, "entrypoint": by, "cwd": cwd}
        chat(A, said("fix the lamp"), {"type": "ai-title", "aiTitle": "Lamp"}, {"type": "custom-title", "customTitle": "Projecto"}, at=3000)
        chat(B, said("<command-name>/x</command-name>", cwd=d + "/not-there"), said("hello\nthere", cwd=d + "/not-there"), at=2000)
        chat(C, said("hi", by="sdk-cli"))                    # a script's
        chat(D, {"type": "mode", "mode": "normal"})          # nothing was said
        chat("notes", said("x"))
        chat(E, said("open now"), at=4000)
        os.symlink("/etc/passwd", f"{d}/p/f0000000-0000-4000-8000-000000000000.jsonl")
        return A, B, E, chat

    def test_past_sessions_are_every_conversation_that_is_not_open(self):
        with tempfile.TemporaryDirectory() as d:
            A, B, E, chat = self.chats(d)
            found = helper.past_sessions([{"session": E}], d)
            self.assertEqual([(s["id"], s["name"], s["lastAt"], s["gone"]) for s in found], [(A, "Projecto", 3000, False), (B, "hello there", 2000, True)])
            path = chat(A, {"type": "custom-title", "customTitle": "Renamed"}, at=5000)
            with open(path, "a") as f: f.write('{"type":"custom-title","customTitle":"Half')   # being written right now
            self.assertEqual(helper.past_sessions([{"session": E}], d)[0]["name"], "Renamed")
            os.remove(path)
            self.assertNotIn(A, [s["id"] for s in helper.past_sessions([], d)])
            with mock.patch.object(helper, "CHATS_DIR", d):
                live = helper.with_titles([{"session": E, "name": "p-8e", "derived": True}, {"session": E, "name": "Mine", "derived": False}, {"session": "../x", "name": "y", "derived": True}])
            self.assertEqual([s["name"] for s in live], ["open now", "Mine", "y"])

    def test_a_past_session_starts_in_its_folder_with_remote_control_and_no_shell(self):
        A, B = "a0000000-0000-4000-8000-000000000000", "b0000000-0000-4000-8000-000000000000"
        past = [{"id": A, "name": "Fix $(reboot); it", "cwd": "/home/archit/x y", "gone": False}, {"id": B, "name": "b", "cwd": "/gone", "gone": True}]
        calls, live = [], []
        def runner(cmd):
            calls.append(cmd)
            if "new-session" in cmd: live.append({"session": A})
            return 0, "1\n3\n" if "list-sessions" in cmd else "", ""
        with mock.patch.object(helper, "live_sessions", lambda: list(live)):
            for bad in ("c0000000-0000-4000-8000-000000000000", B, None, [A], "; reboot"):
                with self.assertRaises(ValueError):
                    helper.start_past(bad, lambda _: past, runner)
            self.assertEqual(calls, [])
            helper.start_past(A, lambda _: past, runner)
            made = calls[1]
            self.assertNotIn("--scope", made)   # a scope would hand this service's umask and read-only /usr to every tab
            self.assertTrue({"--property=UMask=0022", "--expand-environment=no"} <= set(made))
            self.assertEqual(made[made.index("new-session"):], ["new-session", "-d", "-s", "2", "-c", "/home/archit/x y", "-x", "120", "-y", "40",
                                                                "claude", "--resume", A, "--remote-control=Fix $(reboot); it"])
            with self.assertRaisesRegex(ValueError, "already open"):
                helper.start_past(A, lambda _: [], runner)
            live.clear()
            with self.assertRaisesRegex(RuntimeError, "tab 2"):
                helper.start_past(A, lambda _: past, lambda cmd: (0, "1\n3\n" if "list-sessions" in cmd else "", ""), wait=0)

    def test_an_open_session_is_stopped_only_when_it_is_listed(self):
        live, sent = [{"id": "12"}], []
        helper.stop_live("12", live, lambda pid, sig: sent.append((pid, sig)))
        self.assertEqual(sent, [(12, helper.signal.SIGTERM)])
        for bad in ("13", "12; kill 1", "-1", None, 12, ["12"]):
            with self.assertRaises(ValueError):
                helper.stop_live(bad, live, lambda pid, sig: sent.append((pid, sig)))
        self.assertEqual(len(sent), 1)


class HostAndNetwork(unittest.TestCase):
    DEV = """Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 5000 10 0 0 0 0 0 0 5000 10 0 0 0 0 0 0
  eth0: 1000 20 0 0 0 0 0 0 400 5 0 0 0 0 0 0
 wlan0: 200 2 0 0 0 0 0 0 100 1 0 0 0 0 0 0
tailscale0: 9000 9 0 0 0 0 0 0 9000 9 0 0 0 0 0 0
"""

    def test_totals_skip_loopback_and_tailscale(self):
        self.assertEqual(helper.net_totals(self.DEV), (1200, 500))

    def test_rate_is_per_second_and_zero_first(self):
        helper.net_last.update(at=0.0, rx=0, tx=0)
        self.assertEqual(helper.net_rate(100.0, self.DEV), (0, 0))
        later = self.DEV.replace("eth0: 1000", "eth0: 3000").replace("0 400 5", "0 1400 5")
        self.assertEqual(helper.net_rate(102.0, later), (1000, 500))
        self.assertEqual(helper.net_rate(104.0, self.DEV), (0, 0))  # counters went back (restart): no negative rate

    def test_os_name(self):
        self.assertEqual(helper.os_name('NAME="Ubuntu"\nPRETTY_NAME="Ubuntu 26.04 LTS"\n'), "Ubuntu 26.04 LTS")
        self.assertEqual(helper.os_name(""), "Linux")


class Password(unittest.TestCase):
    def test_new_hash_new_login_secret_widget_keys_kept(self):
        import tempfile, base64 as b64
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "auth.json")
            with open(path, "w") as f:
                json.dump({"salt": "s", "hash": "h", "secret": "OLD", "totp": "T", "backup": ["x"]}, f)
            salt, hsh = b64.b64encode(b"s" * 16).decode(), b64.b64encode(b"h" * 32).decode()
            helper.set_password(f"{salt}:{hsh}", path)
            with open(path) as f:
                data = json.load(f)
            self.assertEqual((data["salt"], data["hash"], data["totp"], data["backup"], data["wsecret"]), (salt, hsh, "T", ["x"], "OLD"))
            self.assertNotEqual(data["secret"], "OLD")
            helper.set_password(f"{salt}:{hsh}", path)  # a second change keeps the same widget secret
            with open(path) as f:
                self.assertEqual(json.load(f)["wsecret"], "OLD")
            for bad in ["", "x:y", f"{salt}:{hsh};rm -rf /", f"{salt} {hsh}"]:
                with self.assertRaises(ValueError):
                    helper.set_password(bad, path)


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

    def test_a_container_started_on_its_own_works_too(self):
        with mock.patch.object(helper, "containers", lambda: [c("brave_montalcini", None, status="exited"), c("n", "n8n")]):
            helper.handle("app.start", "brave_montalcini", self.runner)
            helper.handle("app.stop", "n8n", self.runner)
            self.refuse_more = [a for a in ("n", "None", "-v")]
            for bad in self.refuse_more:
                with self.assertRaises(ValueError):
                    helper.handle("app.start", bad, self.runner)
        self.assertEqual(self.calls, [["docker", "start", "brave_montalcini"], ["docker", "compose", "-p", "n8n", "stop", "-t", "60"]])

    def test_an_app_stopped_from_here_is_marked_until_it_is_started(self):
        helper.by_hand.clear()
        with mock.patch.object(helper, "containers", lambda: [c("n", "n8n")]):
            helper.handle("app.stop", "n8n", self.runner)
            self.assertEqual(helper.by_hand, {"n8n"})
            helper.handle("app.start", "n8n", self.runner)
            self.assertEqual(helper.by_hand, set())
            with self.assertRaises(RuntimeError):
                helper.handle("app.stop", "n8n", lambda cmd, timeout=0: (1, "", "no"))
            self.assertEqual(helper.by_hand, set())   # it did not stop

    def test_reads_the_watchers_and_the_last_self_repair(self):
        with tempfile.TemporaryDirectory() as d:
            for name, text in (("issues", "undervoltage detected\n"), ("problems", "Docker|Docker is not answering\n"), ("last.txt", "2026-12-19 22:53:30\n11 of 13 containers running\nACTION n8n: started\nPROBLEM x: failed\n")):
                with open(os.path.join(d, name), "w") as f:
                    f.write(text)
            j = lambda n: os.path.join(d, n)
            self.assertEqual(helper.watch_issues((j("issues"), j("problems"))), [{"source": "disk", "text": "undervoltage detected"}, {"source": "health", "text": "Docker is not answering"}])
            h = helper.heal(j("last.txt"))
            self.assertEqual((h["summary"], h["actions"], h["problems"]), ("11 of 13 containers running", ["n8n: started"], ["x: failed"]))
            self.assertIsNone(helper.heal(j("none")))

    def test_the_fan_is_set_only_to_known_states_and_only_once_it_obeys(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(helper, "FAN_STATE", f"{d}/state"), mock.patch.object(helper, "FAN_COMMAND", f"{d}/run/mode"):
            def says(**k):
                with open(helper.FAN_STATE, "w") as f:
                    json.dump({"on": False, "mode": "auto", "command": "", "high": 65.0, "low": 40.0, **k}, f)
            self.assertIsNone(helper.fan())
            with self.assertRaises(RuntimeError):
                helper.handle("fan.set", "on", self.runner)          # no fan service
            says()
            self.assertEqual(helper.fan(), {"on": False, "mode": "auto", "high": 65, "low": 40, "command": ""})
            for bad in ("full", "on; reboot", None, ""):
                with self.assertRaises(ValueError):
                    helper.handle("fan.set", bad, self.runner)
            with self.assertRaisesRegex(RuntimeError, "did not answer"):
                helper.set_fan("on", wait=0.2)
            before = os.umask(0o117)   # as in main()
            self.addCleanup(os.umask, before)
            with mock.patch.object(helper.time, "sleep", lambda _: says(on=True, mode="on", command=helper.read(helper.FAN_COMMAND))):
                helper.handle("fan.set", "on", self.runner)
            self.assertEqual((helper.fan()["on"], helper.fan()["mode"]), (True, "on"))
            self.assertEqual([os.stat(p).st_mode & 0o777 for p in (f"{d}/run", helper.FAN_COMMAND)], [0o755, 0o644])   # the fan script can read it
            self.assertIsNone(helper.fan(now=helper.time.time() + 60))   # it went quiet

    def test_reboot_is_queued(self):
        helper.handle("pi.reboot", None, self.runner)
        self.assertEqual(self.calls, [["systemctl", "--no-block", "reboot"]])

    def test_shutdown_is_queued_and_powers_off(self):
        helper.handle("pi.shutdown", None, self.runner)
        self.assertEqual(self.calls, [["systemctl", "--no-block", "poweroff"]])

    def test_tailscale_cannot_be_stopped(self):
        self.refuse("app.stop", "tailscale")
        self.refuse("app.restart", "tailscale")

    def test_restart_runs_compose_for_that_project_only(self):
        helper.handle("app.restart", "n8n", self.runner)
        self.assertEqual(self.calls, [["docker", "compose", "-p", "n8n", "restart", "-t", "60"]])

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
    ACCOUNTS = [{"number": 1, "label": "one@example.test"}, {"number": 2, "label": "two@example.test"}]

    def setUp(self):
        self.calls = []
        self.tmp = tempfile.TemporaryDirectory()
        d = self.tmp.name
        self.patches = [
            mock.patch.object(helper, "user_systemctl", lambda *a: (self.calls.append(("systemctl",) + a), (0, "", ""))[1]),
            mock.patch.object(helper, "as_user", lambda cmd, content=None: (self.calls.append(("as_user", tuple(cmd), content)), (0, "", ""))[1]),
            mock.patch.object(helper, "hi_accounts", lambda fresh=False: self.ACCOUNTS),
            mock.patch.object(helper, "HI_DIR", d),
            mock.patch.object(helper, "HI_TIMER", os.path.join(d, "claude-hi.timer")),
            mock.patch.object(helper, "HI_STATE", os.path.join(d, "last")),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.tmp.cleanup()

    def wrote(self):
        return {c[1][1]: c[2] for c in self.calls if c[0] == "as_user" and c[1][0] == "tee"}

    def test_send_now_only_starts_the_user_service(self):
        helper.handle("claude.hi")
        self.assertEqual(self.calls, [("systemctl", "start", "--no-block", "claude-hi.service")])

    def test_one_account_gets_its_own_timer_and_the_other_is_left_alone(self):
        helper.handle("claude.schedule", "1=08:00")
        wrote = self.wrote()
        self.assertEqual(list(wrote), [helper.hi_timer(1)])
        self.assertIn("OnCalendar=*-*-* 08:00:00", wrote[helper.hi_timer(1)])
        self.assertIn("Unit=claude-hi@1.service", wrote[helper.hi_timer(1)])
        self.assertIn(("systemctl", "enable", "--now", "claude-hi-1.timer"), self.calls)
        self.assertNotIn("claude-hi-2.timer", " ".join(str(c) for c in self.calls))

    def test_each_account_has_its_own_time(self):
        helper.handle("claude.schedule", "1=08:00")
        helper.handle("claude.schedule", "2=09:30")
        wrote = self.wrote()
        self.assertIn("OnCalendar=*-*-* 08:00:00", wrote[helper.hi_timer(1)])
        self.assertIn("OnCalendar=*-*-* 09:30:00", wrote[helper.hi_timer(2)])
        self.assertIn("Unit=claude-hi@2.service", wrote[helper.hi_timer(2)])

    def test_off_for_one_account_removes_only_its_timer(self):
        helper.handle("claude.schedule", "2=off")
        self.assertIn(("systemctl", "disable", "--now", "claude-hi-2.timer"), self.calls)
        self.assertIn(("as_user", ("rm", "-f", helper.hi_timer(2)), None), self.calls)
        self.assertNotIn("claude-hi-1.timer", " ".join(str(c) for c in self.calls))

    def test_a_plain_time_still_sets_every_account(self):   # clients from before per-account times send this
        helper.handle("claude.schedule", "07:30")
        wrote = self.wrote()
        self.assertEqual(sorted(wrote), [helper.hi_timer(1), helper.hi_timer(2)])
        self.assertTrue(all("OnCalendar=*-*-* 07:30:00" in t for t in wrote.values()))

    def test_the_earlier_single_timer_is_handed_down_and_retired(self):
        open(helper.HI_TIMER, "w").write(helper.timer_unit("07:00"))
        helper.handle("claude.schedule", "2=09:30")
        wrote = self.wrote()
        self.assertIn("OnCalendar=*-*-* 07:00:00", wrote[helper.hi_timer(1)])   # account 1 keeps the time it had
        self.assertIn("OnCalendar=*-*-* 09:30:00", wrote[helper.hi_timer(2)])
        self.assertIn(("systemctl", "disable", "--now", "claude-hi.timer"), self.calls)
        self.assertIn(("as_user", ("rm", "-f", helper.HI_TIMER), None), self.calls)

    def test_only_real_times_and_real_accounts(self):
        for bad in ("24:00", "7:30", "07:60", "07:30;rm", "", None, ["07:30"], "1=24:00", "1=7:30", "x=08:00", "1=", "9=08:00", "1=08:00;rm"):
            with self.assertRaises(ValueError, msg=repr(bad)):
                helper.handle("claude.schedule", bad)
        self.assertEqual(self.calls, [])

    def test_status_gives_each_account_its_time_and_last_run(self):
        d = self.tmp.name
        open(helper.hi_timer(1), "w").write(helper.timer_unit("08:00", 1))
        open(helper.hi_timer(2), "w").write(helper.timer_unit("09:30", 2))
        open(helper.HI_STATE, "w").write("1800000000 ok 2/2\n")
        open(helper.HI_STATE + ".1", "w").write("1800000000 ok\n")
        open(helper.HI_STATE + ".2", "w").write("root:x:0:0 junk here\n")   # anything else in those files is ignored
        got = helper.claude_hi()
        self.assertEqual(got["at"], "08:00")
        self.assertEqual(got["accounts"], [
            {"number": 1, "label": "one@example.test", "at": "08:00", "lastAt": 1800000000, "lastOk": True},
            {"number": 2, "label": "two@example.test", "at": "09:30", "lastAt": None, "lastOk": None}])
        self.assertEqual((got["lastAt"], got["lastOk"], got["lastText"], got["running"]), (1800000000, True, "2/2", False))
        open(helper.HI_STATE, "w").write("root:x:0:0 junk here\n")
        self.assertEqual(helper.claude_hi()["lastAt"], None)

    def test_an_account_without_a_timer_follows_the_earlier_single_one(self):
        open(helper.HI_TIMER, "w").write(helper.timer_unit("07:00"))
        self.assertEqual([a["at"] for a in helper.claude_hi()["accounts"]], ["07:00", "07:00"])

    def test_no_timer_means_off(self):
        got = helper.claude_hi()
        self.assertEqual((got["at"], [a["at"] for a in got["accounts"]]), (None, [None, None]))


class HiAccounts(unittest.TestCase):
    def tearDown(self):
        helper._hi_accounts = (0.0, [])

    def run_with(self, out, code=0, fresh=True):
        helper._hi_accounts = (0.0, [])
        with mock.patch.object(helper, "as_user", lambda cmd, content=None: (code, out, "")):
            return helper.hi_accounts(fresh)

    def test_reads_numbers_and_labels(self):
        got = self.run_with('{"accounts": [{"number": 1, "email": "a@x.test"}, {"number": 2}]}')
        self.assertEqual(got, [{"number": 1, "label": "a@x.test"}, {"number": 2, "label": "Account 2"}])

    def test_a_notice_before_the_json_is_skipped(self):
        got = self.run_with('A newer version is available\n{"accounts": [{"number": 3, "email": "c@x.test"}]}')
        self.assertEqual([a["number"] for a in got], [3])

    def test_when_cswap_cannot_be_read_the_last_list_stays(self):
        self.run_with('{"accounts": [{"number": 1}]}')
        with mock.patch.object(helper, "as_user", lambda cmd, content=None: (1, "", "boom")):
            self.assertEqual([a["number"] for a in helper.hi_accounts(True)], [1])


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
