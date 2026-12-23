#!/usr/bin/env python3
"""homelab-dash user service: the web terminal and file manager.

Runs as the ordinary login user (NOT root), so the kernel limits it to exactly what that user can do over SSH.
It speaks HTTP on a unix socket that only the dashboard's web app can open. Every request except /unlock and /challenge
needs an unlock token, which this process issues only after checking the password itself, or the signature of a device key
(a fingerprint) that was registered while unlocked: the web app alone cannot open it.
Standard library only.
"""
import base64, fcntl, hashlib, hmac, http.server, json, os, re, secrets, select, shutil, signal, socketserver, struct, subprocess, termios, threading, time
from urllib.parse import parse_qs, urlsplit

SOCKET = os.environ.get("USER_SOCKET", "/run/homelab-dash-user/user.sock")
GROUP = os.environ.get("SOCKET_GROUP", "homelab-dash")
AUTH_FILE = os.environ.get("AUTH_FILE", "/etc/homelab-dash/auth.json")
HOME = os.environ.get("HOME", "/home/archit")
ROOTS = {"home": HOME, "data": os.environ.get("DATA_ROOT", "/DATA")}
TRASH = os.path.join(HOME, ".trash")
IDLE = 30 * 60  # seconds without a keystroke or file action before it locks again
MAX_TERMINALS = 6  # pages and phones attached at once; each shows one tab
KEYS_FILE = os.path.join(HOME, ".config/homelab-dash/unlock-keys.json")
MAX_KEYS = 20  # the oldest goes first
CHALLENGE_S = 120  # how long a device has to sign
POLL = 20  # seconds an output request waits for something to say
BEAT = 15  # an open stream says something at least this often, so nothing on the way (Cloudflare: 100 s) takes it for dead
STREAM_FOR = 600  # then it ends, at a quiet moment, and the page opens the next one
KEEP = 262144  # the newest output kept per view: a page whose connection broke goes on where it was
AHEAD = 10  # seconds keys wait for the ones typed before them, sent on another connection
UNSEEN = 45  # a shell nobody has asked about for this long has lost its page
KEEP_FREE = 2 * 1024**3  # an upload may not fill the system disk

# Each terminal tab is a tmux session on its own tmux server (apart from any tmux you run yourself). Closing a page or
# the app, switching pages, or locking only detaches from it: the shell and whatever runs in it go on. A tab ends when
# its shell exits or it is closed with its x. The server runs in your user's systemd manager when there is one, so
# restarting this service (a dashboard update) doesn't end the tabs either.
TMUX = os.environ.get("TMUX_SERVER", "homelab-dash")
TAB = re.compile(r"^[1-9][0-9]{0,2}$")  # tab names: 1, 2, 3...
TMUX_CONF = """set -g mouse on
set -g history-limit 50000
set -g status off
set -g escape-time 10
set -g focus-events on
set -g default-terminal tmux-256color
set -as terminal-features ',xterm-256color:RGB'
set -g window-size latest
set -g aggressive-resize on
set -g allow-rename off
"""

tokens = {}  # unlock token -> [last use, password hash it was issued for]
fails = []
challenges = {}  # waiting to be signed -> when it was made; each works once
terminals = {}
guard = threading.Lock()


class Refused(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def load_auth():
    try:
        with open(AUTH_FILE) as f:
            return json.load(f)
    except (OSError, ValueError):
        raise Refused("no dashboard password is set", 503)


def unlock(password, now=None):
    now = now or time.time()
    with guard:
        fails[:] = [t for t in fails if now - t < 300]
        if len(fails) >= 5:
            raise Refused("Too many wrong passwords. Wait five minutes.", 429)
        auth = load_auth()
        given = hashlib.scrypt(str(password).encode(), salt=base64.b64decode(auth["salt"]), n=16384, r=8, p=1, dklen=32)
        if not hmac.compare_digest(given, base64.b64decode(auth["hash"])):
            fails.append(now)
            raise Refused("Wrong password", 403)
        token = secrets.token_urlsafe(32)
        tokens[token] = [now, auth["hash"]]
        return token


# ---- Fingerprint: a device proves itself with a key its security chip only uses after a fingerprint, face or PIN. Only the
# public half is kept here, so this file opens nothing. A new dashboard password ends every key, like every other login.

def era(auth):
    """Which password a key belongs to, without writing the password's own hash to the home folder."""
    return hashlib.sha256(b"unlock-keys:" + auth["hash"].encode()).hexdigest()


def load_keys():
    try:
        with open(KEYS_FILE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return []


def add_key(data):
    """Remember a device's public key. The caller is already unlocked."""
    from cryptography.hazmat.primitives.asymmetric import ec, rsa
    from cryptography.hazmat.primitives.serialization import load_der_public_key
    kind, rp = data.get("kind"), str(data.get("rp") or "")
    if kind not in ("android", "web") or (kind == "web" and not re.fullmatch(r"[a-z0-9.-]{1,253}", rp)):
        raise Refused("unknown kind of key")
    public = load_der_public_key(base64.b64decode(str(data["spki"])[:2000], validate=True))
    if not (isinstance(public, ec.EllipticCurvePublicKey) and public.curve.name == "secp256r1" or isinstance(public, rsa.RSAPublicKey) and public.key_size >= 2048):
        raise Refused("unsupported key")
    ident = secrets.token_urlsafe(12)
    with guard:
        now_era = era(load_auth())
        keys = [k for k in load_keys() if k["era"] == now_era][-(MAX_KEYS - 1):]
        keys.append({"id": ident, "kind": kind, "rp": rp, "spki": data["spki"], "era": now_era, "added": int(time.time())})
        os.makedirs(os.path.dirname(KEYS_FILE), mode=0o700, exist_ok=True)
        fd = os.open(KEYS_FILE + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(keys, f)
        os.replace(KEYS_FILE + ".tmp", KEYS_FILE)
    return ident


def challenge(now=None):
    now = now or time.time()
    with guard:
        for old in [c for c, at in challenges.items() if now - at > CHALLENGE_S] + list(challenges)[:-50]:
            challenges.pop(old, None)
        fresh = secrets.token_urlsafe(32)
        challenges[fresh] = now
        return fresh


def signed_bytes(key, data, asked):
    """What the device's signature must cover. A browser (WebAuthn) wraps the challenge with the site it was shown on and
    whether it checked the person; both must be right."""
    if key["kind"] == "android":
        return b"homelab-unlock:" + asked.encode()
    client, auth = base64.b64decode(data["clientData"]), base64.b64decode(data["authData"])
    said = json.loads(client)
    origin = urlsplit(str(said.get("origin")))
    if said.get("type") != "webauthn.get" or said.get("challenge") != asked or origin.hostname != key["rp"]:
        raise ValueError("not for this challenge")
    if auth[:32] != hashlib.sha256(key["rp"].encode()).digest() or auth[32] & 5 != 5:   # present and verified
        raise ValueError("the person was not checked")
    return auth + hashlib.sha256(client).digest()


def unlock_with_key(data, now=None):
    now = now or time.time()
    refused = Refused("This device's fingerprint is not accepted any more. Use your password.", 403)
    asked = str(data.get("challenge"))
    with guard:
        made = challenges.pop(asked, 0)
        auth = load_auth()
        key = next((k for k in load_keys() if hmac.compare_digest(k["id"], str(data.get("key"))) and k["era"] == era(auth)), None)
        if not key:
            raise refused
        if now - made > CHALLENGE_S:
            raise Refused("That took too long. Try again.", 408)
        from cryptography.exceptions import InvalidSignature
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.asymmetric import ec, padding
        from cryptography.hazmat.primitives.serialization import load_der_public_key
        public = load_der_public_key(base64.b64decode(key["spki"]))
        try:
            rest = (ec.ECDSA(hashes.SHA256()),) if isinstance(public, ec.EllipticCurvePublicKey) else (padding.PKCS1v15(), hashes.SHA256())
            public.verify(base64.b64decode(data["signature"]), signed_bytes(key, data, asked), *rest)
        except (InvalidSignature, ValueError, KeyError, TypeError, IndexError, AttributeError):
            raise refused
        token = secrets.token_urlsafe(32)
        tokens[token] = [now, auth["hash"]]
        return token


def check(token, touch=True, now=None):
    """Is this token still good? `touch` counts the request as activity; watching output does not."""
    now = now or time.time()
    entry = tokens.get(token or "")
    if not entry or now - entry[0] > IDLE or entry[1] != load_auth()["hash"]:
        tokens.pop(token or "", None)
        raise Refused("Locked. Enter your password again.", 423)
    if touch:
        entry[0] = now


def inside(root, rel):
    """The real path of `rel` under a named root. Anything that leads outside it, symlinks included, is refused."""
    if root not in ROOTS:
        raise Refused("unknown folder")
    base = os.path.realpath(ROOTS[root])
    path = os.path.realpath(os.path.join(base, str(rel).lstrip("/")))
    if path != base and not path.startswith(base + os.sep):
        raise Refused("that path leads outside this folder")
    return path


def entry_path(root, rel):
    """Like inside(), but for renaming or deleting: the last part stays as named, so a link is handled, not its target."""
    parent, name = os.path.split(str(rel).strip("/"))
    if name in ("", ".", ".."):
        raise Refused("choose a file or folder")
    return os.path.join(inside(root, parent), name)


def clean_name(name):
    if not isinstance(name, str) or name in ("", ".", "..") or "/" in name or "\0" in name or len(name.encode()) > 255:
        raise Refused("that name is not allowed")
    return name


def listing(root, rel):
    path = inside(root, rel)
    items = []
    with os.scandir(path) as entries:
        for e in entries:
            try:
                info = e.stat(follow_symlinks=False)
                items.append({"name": e.name, "dir": e.is_dir(), "link": e.is_symlink(), "size": info.st_size, "at": int(info.st_mtime)})
            except OSError:
                continue
    items.sort(key=lambda i: (not i["dir"], i["name"].lower()))
    return {"items": items[:2000], "more": max(0, len(items) - 2000)}


def make_folder(root, rel, name):
    os.mkdir(os.path.join(inside(root, rel), clean_name(name)))


def rename(root, rel, name):
    old = entry_path(root, rel)
    new = os.path.join(os.path.dirname(old), clean_name(name))
    if os.path.lexists(new):
        raise Refused("something with that name already exists", 409)
    os.rename(old, new)


def trash(root, rel):
    """Nothing is erased: it moves to ~/.trash, which is emptied by hand."""
    path = entry_path(root, rel)
    bin_ = os.path.realpath(TRASH)
    if path == bin_ or path.startswith(bin_ + os.sep):
        raise Refused("this is already the trash; empty it from the terminal")
    if bin_.startswith(path + os.sep) or not os.path.lexists(path):
        raise Refused("cannot move that to the trash")
    os.makedirs(bin_, mode=0o700, exist_ok=True)
    shutil.move(path, os.path.join(bin_, f"{time.strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(2)}-{os.path.basename(path)}"[:250]))


def save(root, rel, name, source, length):
    folder = inside(root, rel)
    target = os.path.join(folder, clean_name(name))
    if os.path.lexists(target):
        raise Refused("a file with that name already exists", 409)
    if length > shutil.disk_usage(folder).free - KEEP_FREE:
        raise Refused("not enough free disk space", 507)
    part = os.path.join(folder, f".upload-{secrets.token_hex(6)}.part")
    try:
        with open(part, "xb") as f:
            left = length
            while left:
                chunk = source.read(min(left, 1 << 16))
                if not chunk:
                    raise Refused("the upload stopped early")
                f.write(chunk)
                left -= len(chunk)
        os.link(part, target)  # fails, instead of overwriting, if the name appeared meanwhile
    finally:
        if os.path.exists(part):
            os.unlink(part)


def shell_env():
    uid = os.getuid()
    return {"HOME": HOME, "USER": os.environ.get("USER", "archit"), "SHELL": "/bin/bash", "TERM": "xterm-256color", "LANG": "C.UTF-8",
            "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"), "XDG_RUNTIME_DIR": f"/run/user/{uid}",
            "DBUS_SESSION_BUS_ADDRESS": f"unix:path=/run/user/{uid}/bus"}


def tmux(*args):
    conf = os.path.join(os.path.dirname(SOCKET) or ".", "tmux.conf")
    if not os.path.exists(conf):
        with open(conf, "w") as f:
            f.write(TMUX_CONF)
    return ["tmux", "-L", TMUX, "-f", conf, *args]


def tabs():
    """The open tabs, oldest first: name, what runs in it now, where, and whether a page or phone shows it."""
    if not shutil.which("tmux"):
        return []
    out = subprocess.run(tmux("list-sessions", "-F", "#{session_name}\t#{pane_current_command}\t#{pane_current_path}\t#{session_attached}\t#{session_created}"),
                         env=shell_env(), capture_output=True, text=True, timeout=10).stdout
    found = []
    for line in out.splitlines():
        name, command, path, attached, created = (line.split("\t") + [""] * 5)[:5]
        if TAB.match(name):
            where = "~" + path[len(HOME):] if path == HOME or path.startswith(HOME + "/") else path
            found.append({"name": name, "command": command, "where": where, "attached": attached.isdigit() and int(attached) > 0,
                          "created": int(created) if created.isdigit() else 0})
    return sorted(found, key=lambda t: int(t["name"]))


def new_tab_name(names):
    n = 1
    while str(n) in names:
        n += 1
    if n > 20:
        raise Refused("20 tabs are open; close one first", 429)
    return str(n)


def make_tab(name, cols, rows):
    """Starts a tab's shell, detached, in your user's own systemd manager when there is one."""
    create = tmux("new-session", "-d", "-s", name, "-c", HOME, "-x", str(cols), "-y", str(rows))
    env = shell_env()
    scoped = ["systemd-run", "--user", "--scope", "--quiet", "--collect", f"--unit=homelab-tab-{name}-{secrets.token_hex(3)}", "--", *create]
    if not shutil.which("systemd-run") or subprocess.run(scoped, env=env, capture_output=True, timeout=20).returncode != 0:
        subprocess.run(create, env=env, capture_output=True, timeout=20, check=True)


def close_tab(name):
    if not TAB.match(name or ""):
        raise Refused("unknown tab", 404)
    subprocess.run(tmux("kill-session", "-t", f"={name}"), env=shell_env(), capture_output=True, timeout=10)
    print(f"terminal tab {name} closed", flush=True)


class Terminal:
    """One page or phone looking at one tab: a tmux client in a terminal of its own. Closing it only detaches."""

    def __init__(self, token, cols, rows, tab=None):
        self.token = token
        self.master, slave = os.openpty()
        self.resize(cols, rows)
        env = shell_env()
        if shutil.which("tmux"):
            names = [t["name"] for t in tabs()]
            if tab is None or tab not in names:
                tab = tab if tab and TAB.match(tab) else new_tab_name(names)
                make_tab(tab, cols, rows)
            self.tab = tab
            command = tmux("attach-session", "-t", f"={tab}")
        else:  # no tmux: a plain shell that ends with the page, as before
            self.tab = None
            command = ["/bin/bash", "-il"]
        # setsid -c makes the new terminal the shell's (or client's) controlling terminal (job control, Ctrl+C)
        self.process = subprocess.Popen(["setsid", "-c", *command], stdin=slave, stdout=slave, stderr=slave, cwd=HOME, env=env)
        os.close(slave)
        self.seen = time.time()
        self.scrolled = False  # the wheel was turned since the last key
        self.reading = threading.Lock()
        self.total, self.tail = 0, b""  # how many bytes of output there were, and the newest of them
        self.turn = 0  # the newest reader's number: an older one, whose page is gone, stops
        self.keys, self.next = threading.Condition(), 0  # the number of the next input

    def more(self, wait, quiet, limit):
        """What the shell prints within `wait` seconds, gathered until it pauses for `quiet` seconds or there is `limit` of it.
        b"" if nothing came, None once the shell has ended. Only for the holder of `reading`."""
        try:
            if not select.select([self.master], [], [], wait)[0]:
                return b"" if self.process.poll() is None else None
            data = os.read(self.master, 65536)
        except (OSError, ValueError):
            return None  # the shell exited, or it was closed meanwhile
        try:
            while data and len(data) < limit and select.select([self.master], [], [], quiet)[0]:
                more = os.read(self.master, 65536)
                if not more:
                    break
                data += more
        except (OSError, ValueError):
            pass  # it exited just now: first its last words
        if not data:
            return None
        data = data.replace(b"\0", b"")  # means nothing to a terminal; the stream uses it as a sign of life
        self.total += len(data)
        self.tail = (self.tail + data)[-KEEP:]
        return data

    def since(self, at):
        """The output after the first `at` bytes, or None when that is no longer kept."""
        missed = self.total - at
        return None if missed < 0 or missed > len(self.tail) else self.tail[len(self.tail) - missed:]

    def type(self, data, number=None):
        """Keys for the shell. Numbered ones may come out of order, or twice when a reply got lost: each goes in once, in order."""
        with self.keys:
            if number is not None:
                if not self.keys.wait_for(lambda: self.next >= number, AHEAD):
                    raise Refused("earlier keys are missing", 409)
                if number < self.next:
                    return
            self.back_to_the_end(data)
            view = memoryview(data)
            while view:
                view = view[os.write(self.master, view):]
            if number is not None:
                self.next += 1
                self.keys.notify_all()

    def back_to_the_end(self, data):
        """After scrolling up, tmux keeps the keyboard for itself until its scroll mode ends, so a shell looks stuck. Typing
        ends it here, as in any other terminal window."""
        if data.startswith(b"\x1b[<64"):
            self.scrolled = True
        elif self.scrolled and self.tab and not data.startswith((b"\x1b[<", b"\x1b[I", b"\x1b[O")):
            self.scrolled = False
            subprocess.run(tmux("if-shell", "-F", "-t", f"={self.tab}:", "#{pane_in_mode}", f"send-keys -t ={self.tab}: -X cancel"), capture_output=True, timeout=5)

    def resize(self, cols, rows):
        cols, rows = max(20, min(int(cols), 500)), max(5, min(int(rows), 200))
        fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def close(self):
        if self.process.poll() is None:
            try:
                os.killpg(self.process.pid, signal.SIGHUP)  # what closing an SSH window does; a tmux client just detaches
                self.process.wait(2)
            except subprocess.TimeoutExpired:
                os.killpg(self.process.pid, signal.SIGKILL)
                self.process.wait(2)
            except ProcessLookupError:
                pass
        try:
            os.close(self.master)
        except OSError:
            pass


def drop(ident):
    with guard:
        term = terminals.pop(ident, None)
    if term:
        term.close()


def reap():
    """Close shells nobody can see: never opened, or locked."""
    while True:
        time.sleep(15)
        for ident, term in list(terminals.items()):
            try:
                check(term.token, touch=False)
                stale = not term.reading.locked() and time.time() - term.seen > UNSEEN
            except Refused:
                stale = True
            if stale:
                drop(ident)


class Handler(http.server.BaseHTTPRequestHandler):
    def address_string(self):
        return "web"

    def log_message(self, *args):
        pass  # never log request lines: they hold file names

    def reply(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def length(self):
        value = self.headers.get("content-length", "0")
        if not value.isdigit():
            raise Refused("bad length")
        return int(value)

    def body(self, limit=65536):
        if self.length() > limit:
            raise Refused("request too large", 413)
        return self.rfile.read(self.length())

    def handle_any(self):
        try:
            url = urlsplit(self.path)
            query = {k: v[0] for k, v in parse_qs(url.query, keep_blank_values=True).items()}
            self.route(self.command, url.path.strip("/").split("/"), query)
        except Refused as e:
            self.reply({"error": str(e)}, e.status)
        except PermissionError:
            self.reply({"error": "Your user has no permission for that"}, 403)
        except FileNotFoundError:
            self.reply({"error": "That file or folder is not there any more"}, 404)
        except FileExistsError:
            self.reply({"error": "Something with that name already exists"}, 409)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (OSError, ValueError, KeyError, TypeError) as e:
            self.reply({"error": str(e)[:200]}, 400)

    do_GET = do_POST = do_PUT = do_DELETE = handle_any

    def route(self, method, parts, query):
        if method == "POST" and parts == ["unlock"]:
            data = json.loads(self.body())
            token = unlock_with_key(data) if "key" in data else unlock(data.get("password"))
            print(f"unlocked with {'a device key' if 'key' in data else 'the password'}", flush=True)
            return self.reply({"token": token})
        if method == "POST" and parts == ["challenge"]:
            return self.reply({"challenge": challenge()})
        token = self.headers.get("x-unlock", "")
        if method == "POST" and parts == ["lock"]:
            tokens.pop(token, None)
            for ident, term in list(terminals.items()):
                if term.token == token:
                    drop(ident)
            return self.reply({})
        watching = method == "GET" and parts[0] in ("status", "term")
        check(token, touch=not watching)
        where = (query.get("root", "home"), query.get("path", ""))
        if method == "GET" and parts == ["status"]:
            return self.reply({})
        if method == "POST" and parts == ["key"]:
            ident = add_key(json.loads(self.body()))
            print("a device key was added", flush=True)
            return self.reply({"id": ident})
        if method == "GET" and parts == ["files"]:
            return self.reply(listing(*where))
        if method == "GET" and parts == ["file"]:
            return self.download(inside(*where))
        if method == "PUT" and parts == ["file"]:
            save(*where, query.get("name"), self.rfile, self.length())
            print("file uploaded", flush=True)
            return self.reply({})
        if method == "POST" and len(parts) == 1 and parts[0] in ("folder", "rename", "trash"):
            data = json.loads(self.body())
            root, path = data.get("root"), data.get("path", "")
            if parts[0] == "folder":
                make_folder(root, path, data.get("name"))
            elif parts[0] == "rename":
                rename(root, path, data.get("name"))
            else:
                trash(root, path)
            print(f"files: {parts[0]}", flush=True)
            return self.reply({})
        if method == "GET" and parts == ["term"]:
            return self.reply({"tabs": tabs()})
        if method == "POST" and parts == ["term"]:
            data = json.loads(self.body())
            tab = data.get("tab")
            if tab is not None and not TAB.match(str(tab)):
                raise Refused("unknown tab", 404)
            with guard:
                if len(terminals) >= MAX_TERMINALS:
                    raise Refused("too many open terminals; close one first", 429)
                ident = secrets.token_urlsafe(12)
                term = terminals[ident] = Terminal(token, data.get("cols", 80), data.get("rows", 24), None if tab is None else str(tab))
            print("terminal opened", flush=True)
            return self.reply({"id": ident, "tab": term.tab, "stream": True})  # stream: it takes numbered input and output?from=
        if method == "POST" and parts == ["term", "tab"]:
            with guard:  # two quick presses make two tabs, never one name twice
                name = new_tab_name([t["name"] for t in tabs()])
                make_tab(name, 120, 40)
            print(f"terminal tab {name} opened", flush=True)
            return self.reply({"tab": name})
        if method == "DELETE" and len(parts) == 3 and parts[:2] == ["term", "tab"]:
            close_tab(parts[2])
            return self.reply({})
        if len(parts) in (2, 3) and parts[0] == "term" and parts[1] != "tab":
            term = terminals.get(parts[1])
            if not term or term.token != token:
                raise Refused("that terminal is closed", 404)
            if method == "DELETE" and len(parts) == 2:
                drop(parts[1])
                return self.reply({})
            if method == "GET" and parts[2:] == ["output"]:
                if "from" in query:
                    return self.follow(parts[1], term, int(query["from"]), query.get("stream") == "1")
                return self.output(parts[1], term)
            if method == "POST" and parts[2:] == ["input"]:
                term.type(self.body(), int(query["n"]) if "n" in query else None)
                return self.reply({})
            if method == "POST" and parts[2:] == ["size"]:
                data = json.loads(self.body())
                term.resize(data["cols"], data["rows"])
                return self.reply({})
        raise Refused("unknown request", 404)

    def download(self, path):
        if not os.path.isfile(path):
            raise Refused("only files can be downloaded")
        with open(path, "rb") as f:
            self.send_response(200)
            self.send_header("content-type", "application/octet-stream")
            self.send_header("content-length", str(os.fstat(f.fileno()).st_size))
            self.end_headers()
            shutil.copyfileobj(f, self.wfile)

    def send_bytes(self, data=None):
        """A complete reply, or the start of an endless one (which ends when the connection does)."""
        self.send_response(200)
        self.send_header("content-type", "application/octet-stream")
        if data is not None:
            self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(b"\0" if data is None else data)

    def output(self, ident, term):
        """For apps from before `follow`: waits until the shell prints something, then sends it as one complete reply."""
        if not term.reading.acquire(blocking=False):
            raise Refused("this terminal is already open elsewhere", 409)
        data = b""
        try:
            until = time.time() + POLL
            while data == b"" and time.time() < until and ident in terminals:
                data = term.more(0.5, 0.015, 262144)
        finally:
            term.seen = time.time()
            term.reading.release()
        if data is None or not data and ident not in terminals:
            drop(ident)
            raise Refused("The shell has ended", 410)
        self.send_bytes(data)

    def follow(self, ident, term, at, stream):
        """The output after the first `at` bytes. As a stream it goes on: what the shell prints is on its way at once, instead
        of waiting for the page to ask again (a round trip each time: most of a second through Cloudflare). A NUL now and then
        shows that it lives; the page drops those and doesn't count them. A page that sees no stream arrive (some browsers and
        security tools sit on one) asks for complete replies instead. The newest request wins: the one before it has lost its page."""
        with term.keys:
            term.turn += 1
            turn = term.turn
        mine = lambda: term.turn == turn and ident in terminals
        if not term.reading.acquire(timeout=3):
            raise Refused("this terminal is already open elsewhere", 409)
        try:
            data = term.since(at)
            if data is None:
                raise Refused("that terminal is closed", 404)  # too much was missed: the page opens a new view, which redraws all of it
            start = time.time()
            while data == b"" and mine():
                data = term.more(0 if stream else 0.5, 0.004, 65536)
                if stream or time.time() - start > POLL:
                    break
            if data is None:
                drop(ident)
                raise Refused("The shell has ended", 410)
            if not stream:
                return self.send_bytes(data)
            self.connection.settimeout(30)  # a page that takes nothing any more must not hold the terminal
            self.send_bytes()
            said = time.time()
            while data is not None and mine():
                if data:
                    self.wfile.write(data)
                    said = term.seen = time.time()
                elif time.time() - start > STREAM_FOR:
                    break
                elif time.time() - said > BEAT:
                    self.wfile.write(b"\0")
                    said = time.time()
                data = term.more(0.5, 0.004, 65536)  # None: the shell ended, and the next request is told so
        finally:
            term.seen = time.time()
            term.reading.release()


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def main():
    import grp

    if os.path.exists(SOCKET):
        os.unlink(SOCKET)
    os.umask(0o117)
    with Server(SOCKET, Handler) as server:
        gid = grp.getgrnam(GROUP).gr_gid  # allowed without root: this user is a member of the group
        for path, mode in ((os.path.dirname(SOCKET), 0o750), (SOCKET, 0o660)):
            os.chown(path, -1, gid)
            os.chmod(path, mode)
        os.umask(0o022)  # files made from here on get normal permissions
        tmux()  # writes the tabs' settings: the helper may open the first tab (a Claude session started from the dashboard)
        threading.Thread(target=reap, daemon=True).start()
        print(f"listening on {SOCKET}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
