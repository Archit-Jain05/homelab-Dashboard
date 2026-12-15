"""Linux only:  cd pi && python3 -m unittest test_userd"""
import subprocess, base64, hashlib, http.client, io, json, os, socket, tempfile, threading, time, unittest

import userd


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = os.path.realpath(self.tmp.name)
        self.home, self.outside = os.path.join(root, "home"), os.path.join(root, "outside")
        os.makedirs(self.home)
        os.makedirs(self.outside)
        userd.HOME = self.home
        userd.ROOTS = {"home": self.home}
        userd.TRASH = os.path.join(self.home, ".trash")
        userd.KEEP_FREE = 0
        userd.AUTH_FILE = os.path.join(root, "auth.json")
        self.set_password("test-only-password")
        userd.tokens.clear()
        userd.fails.clear()

    def set_password(self, pw):
        salt = os.urandom(16)
        digest = hashlib.scrypt(pw.encode(), salt=salt, n=16384, r=8, p=1, dklen=32)
        with open(userd.AUTH_FILE, "w") as f:
            json.dump({"salt": base64.b64encode(salt).decode(), "hash": base64.b64encode(digest).decode(), "secret": ""}, f)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, *parts, text="x"):
        path = os.path.join(*parts)
        with open(path, "w") as f:
            f.write(text)
        return path


class Lock(Base):
    def test_only_the_password_unlocks_and_five_wrong_ones_stop_it(self):
        userd.check(userd.unlock("test-only-password"))
        for _ in range(5):
            with self.assertRaisesRegex(userd.Refused, "Wrong"):
                userd.unlock("nope")
        with self.assertRaisesRegex(userd.Refused, "Too many"):
            userd.unlock("test-only-password")

    def test_locks_when_idle_but_watching_is_not_activity(self):
        token = userd.unlock("test-only-password")
        start = time.time()
        userd.check(token, touch=False, now=start + userd.IDLE - 5)
        with self.assertRaises(userd.Refused):
            userd.check(token, now=start + userd.IDLE + 5)

    def test_a_new_password_ends_every_unlock(self):
        token = userd.unlock("test-only-password")
        self.set_password("another-password")
        with self.assertRaises(userd.Refused):
            userd.check(token)

    def test_a_made_up_token_is_refused(self):
        for token in ("", None, "guess"):
            with self.assertRaises(userd.Refused):
                userd.check(token)


class Files(Base):
    def test_paths_cannot_leave_the_folder(self):
        os.symlink(self.outside, os.path.join(self.home, "escape"))
        for rel in ("..", "../outside", "a/../../outside", "escape", "escape/x"):
            with self.assertRaises(userd.Refused, msg=rel):
                userd.inside("home", rel)
        self.assertEqual(userd.inside("home", "/etc"), os.path.join(self.home, "etc"))
        with self.assertRaises(userd.Refused):
            userd.inside("nope", "")

    def test_delete_moves_to_trash_and_never_the_root_or_a_link_target(self):
        kept = self.write(self.outside, "kept")
        os.symlink(kept, os.path.join(self.home, "link"))
        userd.trash("home", "link")
        self.assertTrue(os.path.exists(kept))
        self.write(self.home, "a.txt")
        userd.trash("home", "a.txt")
        self.assertEqual(sorted(n.split("-", 3)[3] for n in os.listdir(userd.TRASH)), ["a.txt", "link"])
        for rel in ("", "/", ".", "x/..", ".trash", ".trash/" + os.listdir(userd.TRASH)[0]):
            with self.assertRaises(userd.Refused, msg=rel):
                userd.trash("home", rel)

    def test_upload_and_rename_never_overwrite(self):
        self.write(self.home, "a", text="old")
        with self.assertRaises(userd.Refused):
            userd.save("home", "", "a", io.BytesIO(b"new"), 3)
        userd.save("home", "", "b", io.BytesIO(b"new"), 3)
        with self.assertRaises(userd.Refused):
            userd.rename("home", "b", "a")
        with self.assertRaises(userd.Refused):
            userd.save("home", "", "../c", io.BytesIO(b"n"), 1)
        with self.assertRaises(userd.Refused):
            userd.save("home", "", "short", io.BytesIO(b"n"), 9)
        self.assertEqual(sorted(i["name"] for i in userd.listing("home", "")["items"]), ["a", "b"])


class OverTheSocket(Base):
    """The real server and a real shell."""

    def setUp(self):
        super().setUp()
        self.sock = os.path.join(self.tmp.name, "u.sock")
        userd.SOCKET = self.sock  # the tmux settings file goes beside it
        userd.TMUX = f"test-{os.getpid()}-{time.time_ns()}"  # its own tmux server: never a real tab
        self.server = userd.Server(self.sock, userd.Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        for ident in list(userd.terminals):
            userd.drop(ident)
        subprocess.run(userd.tmux("kill-server"), env=userd.shell_env(), capture_output=True)
        self.server.shutdown()
        self.server.server_close()
        super().tearDown()

    def open(self, method, path, body=None, token=None):
        conn = http.client.HTTPConnection("x", timeout=10)
        conn.sock = socket.socket(socket.AF_UNIX)
        conn.sock.settimeout(10)
        conn.sock.connect(self.sock)
        conn.request(method, path, body=body, headers={"x-unlock": token} if token else {})
        return conn.getresponse()

    def call(self, *args, **kw):
        res = self.open(*args, **kw)
        return res.status, res.read()

    def test_everything_is_locked_without_a_token(self):
        for method, path in (("GET", "/files"), ("GET", "/file?path=a"), ("PUT", "/file?name=a"), ("POST", "/term"), ("POST", "/trash")):
            self.assertEqual(self.call(method, path)[0], 423, path)

    def read_until(self, ident, token, text, seconds=10):
        seen, until = b"", time.time() + seconds
        while text not in seen and time.time() < until:
            status, body = self.call("GET", f"/term/{ident}/output", token=token)
            if status != 200:
                break
            seen += body
        return seen

    def unlock(self):
        return json.loads(self.call("POST", "/unlock", json.dumps({"password": "test-only-password"}))[1])["token"]

    def test_a_shell_runs_commands_and_ends_when_it_exits(self):
        token = self.unlock()
        status, body = self.call("POST", "/term", json.dumps({"cols": 90, "rows": 20}), token)
        self.assertEqual(status, 200, body)
        ident, tab = json.loads(body)["id"], json.loads(body)["tab"]
        self.assertEqual(tab, "1")
        self.assertEqual(self.call("POST", f"/term/{ident}/input", b"echo size=$(stty size) sum=$((40+2))\n", token)[0], 200)
        self.assertIn(b"size=20 90 sum=42", self.read_until(ident, token, b"sum=42"))
        self.call("POST", f"/term/{ident}/input", b"exit" + bytes([10]), token)
        until = time.time() + 10
        while self.call("GET", f"/term/{ident}/output", token=token)[0] == 200 and time.time() < until:
            pass
        self.assertNotIn(ident, userd.terminals)
        self.assertEqual(json.loads(self.call("GET", "/term", token=token)[1])["tabs"], [])

    def test_tabs_outlive_the_page_and_the_lock_and_end_only_when_closed(self):
        token = self.unlock()
        first = json.loads(self.call("POST", "/term", json.dumps({"cols": 80, "rows": 24}), token)[1])
        self.call("POST", f"/term/{first['id']}/input", b"MARK=still-here\n", token)
        self.read_until(first["id"], token, b"$", 3)
        second = json.loads(self.call("POST", "/term", json.dumps({"cols": 80, "rows": 24}), token)[1])
        self.assertEqual((first["tab"], second["tab"]), ("1", "2"))
        process = userd.terminals[first["id"]].process
        self.assertEqual(self.call("POST", "/lock", token=token)[0], 200)  # locking (or closing the page) detaches...
        self.assertNotIn(first["id"], userd.terminals)
        self.assertIsNotNone(process.wait(5))
        token = self.unlock()
        self.assertEqual([t["name"] for t in json.loads(self.call("GET", "/term", token=token)[1])["tabs"]], ["1", "2"])  # ...the tabs go on
        again = json.loads(self.call("POST", "/term", json.dumps({"cols": 80, "rows": 24, "tab": "1"}), token)[1])
        self.assertEqual(again["tab"], "1")
        self.call("POST", f"/term/{again['id']}/input", b"echo got-$MARK\n", token)
        self.assertIn(b"got-still-here", self.read_until(again["id"], token, b"got-still-here"))
        made = json.loads(self.call("POST", "/term/tab", "{}", token)[1])["tab"]  # a new tab, joined afterwards
        self.assertEqual(made, "3")
        self.assertEqual(self.call("DELETE", "/term/tab/3", token=token)[0], 200)
        self.assertEqual(self.call("DELETE", "/term/tab/2", token=token)[0], 200)
        self.assertEqual([t["name"] for t in json.loads(self.call("GET", "/term", token=token)[1])["tabs"]], ["1"])
        for bad in ("0", "x", "1;rm", "../1"):
            self.assertIn(self.call("POST", "/term", json.dumps({"tab": bad}), token)[0], (404,), bad)


if __name__ == "__main__":
    unittest.main()
