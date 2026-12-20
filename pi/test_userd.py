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
        userd.challenges.clear()
        userd.KEYS_FILE = os.path.join(root, "config", "keys.json")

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


class Fingerprint(Base):
    """What a phone (android) and a browser (web, WebAuthn) send, made here with real keys."""

    def setUp(self):
        super().setUp()
        from cryptography.hazmat.primitives.asymmetric import ec
        self.private = ec.generate_private_key(ec.SECP256R1())

    def spki(self, private=None):
        from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
        return base64.b64encode((private or self.private).public_key().public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)).decode()

    def sign(self, data, private=None):
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
        private = private or self.private
        how = (padding.PKCS1v15(), hashes.SHA256()) if isinstance(private, rsa.RSAPrivateKey) else (ec.ECDSA(hashes.SHA256()),)
        return base64.b64encode(private.sign(data, *how)).decode()

    def phone(self, ident, asked=None, text=None):
        asked = asked or userd.challenge()
        return {"key": ident, "challenge": asked, "signature": self.sign(text or b"homelab-unlock:" + asked.encode())}

    def browser(self, ident, private=None, rp="lab.test", origin="https://lab.test", flags=5, kind="webauthn.get"):
        asked = userd.challenge()
        client = json.dumps({"type": kind, "challenge": asked, "origin": origin}).encode()
        auth = hashlib.sha256(rp.encode()).digest() + bytes([flags]) + bytes(4)
        return {"key": ident, "challenge": asked, "clientData": base64.b64encode(client).decode(), "authData": base64.b64encode(auth).decode(),
                "signature": self.sign(auth + hashlib.sha256(client).digest(), private)}

    def refuse(self, data, **kw):
        with self.assertRaises(userd.Refused):
            userd.unlock_with_key(data, **kw)

    def test_a_phone_unlocks_once_per_challenge(self):
        ident = userd.add_key({"kind": "android", "spki": self.spki()})
        self.assertEqual(os.stat(userd.KEYS_FILE).st_mode & 0o777, 0o600)
        data = self.phone(ident)
        userd.check(userd.unlock_with_key(data))
        self.refuse(data)                                       # replayed
        self.refuse(self.phone(ident, asked="made-up"))
        self.refuse(self.phone("other"))
        self.refuse(self.phone(ident, text=b"something else"))
        self.refuse(self.phone(ident), now=time.time() + userd.CHALLENGE_S + 5)

    def test_a_new_password_ends_every_key(self):
        ident = userd.add_key({"kind": "android", "spki": self.spki()})
        self.set_password("another-password")
        self.refuse(self.phone(ident))

    def test_a_browser_must_be_on_the_same_site_and_have_checked_the_person(self):
        from cryptography.hazmat.primitives.asymmetric import rsa
        ident = userd.add_key({"kind": "web", "rp": "lab.test", "spki": self.spki()})
        userd.check(userd.unlock_with_key(self.browser(ident)))
        for wrong in ({"origin": "https://evil.test"}, {"rp": "evil.test"}, {"flags": 1}, {"kind": "webauthn.create"}):
            self.refuse(self.browser(ident, **wrong))
        self.refuse(self.phone(ident))                          # a web key cannot be used the phone's simpler way
        hello = rsa.generate_private_key(65537, 2048)           # Windows Hello may use RSA
        ident = userd.add_key({"kind": "web", "rp": "lab.test", "spki": self.spki(hello)})
        userd.check(userd.unlock_with_key(self.browser(ident, hello)))

    def test_only_sound_keys_are_kept_and_not_too_many(self):
        from cryptography.hazmat.primitives.asymmetric import ec, rsa
        for bad in (self.spki(rsa.generate_private_key(65537, 1024)), self.spki(ec.generate_private_key(ec.SECP384R1())), "AAAA"):
            with self.assertRaises((userd.Refused, ValueError)):
                userd.add_key({"kind": "android", "spki": bad})
        first = userd.add_key({"kind": "android", "spki": self.spki()})
        for _ in range(userd.MAX_KEYS):
            userd.add_key({"kind": "android", "spki": self.spki()})
        self.assertEqual(len(userd.load_keys()), userd.MAX_KEYS)
        self.refuse(self.phone(first))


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
        for method, path in (("GET", "/files"), ("GET", "/file?path=a"), ("PUT", "/file?name=a"), ("POST", "/term"), ("POST", "/trash"), ("POST", "/key")):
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

    def test_typing_after_scrolling_up_reaches_the_shell(self):
        if not userd.shutil.which("tmux"):
            self.skipTest("no tmux")
        token = self.unlock()
        tab = json.loads(self.call("POST", "/term/tab", "{}", token=token)[1])["tab"]
        ident = json.loads(self.call("POST", "/term", json.dumps({"cols": 80, "rows": 10, "tab": tab}), token=token)[1])["id"]
        self.call("POST", f"/term/{ident}/input", b"seq 100; echo rea''dy\r", token=token)
        self.assertIn(b"ready", self.read_until(ident, token, b"ready"))
        mode = lambda: subprocess.run(userd.tmux("display", "-p", "-t", f"={tab}:", "#{pane_in_mode}"), capture_output=True, text=True).stdout.strip()
        self.call("POST", f"/term/{ident}/input", b"\x1b[<64;5;5M", token=token)
        time.sleep(0.5)
        self.assertEqual(mode(), "1")
        self.call("POST", f"/term/{ident}/input", b"\x1b[I", token=token)          # the window got the focus: not typing
        self.assertEqual(mode(), "1")
        self.call("POST", f"/term/{ident}/input", b"echo he''re\r", token=token)
        self.assertIn(b"here", self.read_until(ident, token, b"here"))
        self.assertEqual(mode(), "0")
        self.call("DELETE", f"/term/tab/{tab}", token=token)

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
