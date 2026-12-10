#!/usr/bin/env python3
"""homelab-dash user service: the web terminal and file manager.

Runs as the ordinary login user (NOT root), so the kernel limits it to exactly what that user can do over SSH.
It speaks HTTP on a unix socket that only the dashboard's web app can open. Every request except /unlock needs
an unlock token, which this process issues only after checking the password itself: the web app alone cannot open it.
Standard library only.
"""
import base64, fcntl, hashlib, hmac, http.server, json, os, secrets, select, shutil, signal, socketserver, struct, subprocess, termios, threading, time
from urllib.parse import parse_qs, urlsplit

SOCKET = os.environ.get("USER_SOCKET", "/run/homelab-dash-user/user.sock")
GROUP = os.environ.get("SOCKET_GROUP", "homelab-dash")
AUTH_FILE = os.environ.get("AUTH_FILE", "/etc/homelab-dash/auth.json")
HOME = os.environ.get("HOME", "/home/archit")
ROOTS = {"home": HOME, "data": os.environ.get("DATA_ROOT", "/DATA")}
TRASH = os.path.join(HOME, ".trash")
IDLE = 30 * 60  # seconds without a keystroke or file action before it locks again
MAX_TERMINALS = 3
POLL = 20  # seconds an output request waits for something to say
UNSEEN = 45  # a shell nobody has asked about for this long has lost its page
KEEP_FREE = 2 * 1024**3  # an upload may not fill the system disk

tokens = {}  # unlock token -> [last use, password hash it was issued for]
fails = []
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


class Terminal:
    def __init__(self, token, cols, rows):
        self.token = token
        self.master, slave = os.openpty()
        self.resize(cols, rows)
        env = {"HOME": HOME, "USER": os.environ.get("USER", "archit"), "SHELL": "/bin/bash", "TERM": "xterm-256color", "LANG": "C.UTF-8",
               "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"), "XDG_RUNTIME_DIR": f"/run/user/{os.getuid()}"}
        # setsid -c makes the new terminal the shell's controlling terminal (job control, Ctrl+C)
        self.process = subprocess.Popen(["setsid", "-c", "/bin/bash", "-il"], stdin=slave, stdout=slave, stderr=slave, cwd=HOME, env=env)
        os.close(slave)
        self.seen = time.time()
        self.reading = threading.Lock()

    def resize(self, cols, rows):
        cols, rows = max(20, min(int(cols), 500)), max(5, min(int(rows), 200))
        fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def close(self):
        if self.process.poll() is None:
            try:
                os.killpg(self.process.pid, signal.SIGHUP)  # what closing an SSH window does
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
            token = unlock(json.loads(self.body()).get("password"))
            print("unlocked", flush=True)
            return self.reply({"token": token})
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
        if method == "POST" and parts == ["term"]:
            data = json.loads(self.body())
            with guard:
                if len(terminals) >= MAX_TERMINALS:
                    raise Refused("too many open terminals; close one first", 429)
                ident = secrets.token_urlsafe(12)
                terminals[ident] = Terminal(token, data.get("cols", 80), data.get("rows", 24))
            print("terminal opened", flush=True)
            return self.reply({"id": ident})
        if len(parts) in (2, 3) and parts[0] == "term":
            term = terminals.get(parts[1])
            if not term or term.token != token:
                raise Refused("that terminal is closed", 404)
            if method == "DELETE" and len(parts) == 2:
                drop(parts[1])
                return self.reply({})
            if method == "GET" and parts[2:] == ["output"]:
                return self.output(parts[1], term)
            if method == "POST" and parts[2:] == ["input"]:
                view = memoryview(self.body())
                while view:
                    view = view[os.write(term.master, view):]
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

    def output(self, ident, term):
        """Waits until the shell prints something, then sends it as one complete reply. The page asks again at once.
        Complete replies on purpose: some browsers and security tools sit on an endless stream."""
        if not term.reading.acquire(blocking=False):
            raise Refused("this terminal is already open elsewhere", 409)
        data, ended = b"", False
        try:
            until = time.time() + POLL
            while not data and not ended and time.time() < until and ident in terminals:
                try:
                    if select.select([term.master], [], [], 0.5)[0]:
                        data = os.read(term.master, 65536)
                        ended = not data
                        while data and len(data) < 262144 and select.select([term.master], [], [], 0.015)[0]:
                            more = os.read(term.master, 65536)
                            if not more:
                                break
                            data += more
                    else:
                        ended = term.process.poll() is not None
                except (OSError, ValueError):
                    ended = True  # the shell exited, or it was closed meanwhile
        finally:
            term.seen = time.time()
            term.reading.release()
        if not data and (ended or ident not in terminals):
            drop(ident)
            raise Refused("The shell has ended", 410)
        self.send_response(200)
        self.send_header("content-type", "application/octet-stream")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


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
        threading.Thread(target=reap, daemon=True).start()
        print(f"listening on {SOCKET}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
