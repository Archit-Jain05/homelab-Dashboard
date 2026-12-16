"""Receives GitHub's release webhook and rebuilds the apps page.   python hook.py <secret file> <site folder>

Listens on 127.0.0.1:8090; nginx passes apps.<domain>/hook to it. A request is acted on only if its X-Hub-Signature-256
matches the shared secret. What it does with a release event doesn't depend on the payload: it re-reads the releases from
GitHub (sync.py), once shortly after (GitHub may still be attaching files) and once more later, never two at the same time."""
import hashlib
import hmac
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent
MAX_BODY = 1 << 20
DELAYS = (15, 120)   # seconds after the event: files attached late are picked up by the second run
wake = threading.Event()
due = []             # times (monotonic) at which a sync is wanted
lock = threading.Lock()


def valid(secret, body, header):
    want = "sha256=" + hmac.new(secret, body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, header or "")


def worker(site):
    while True:
        wake.wait()
        with lock:
            now = time.monotonic()
            ready = [t for t in due if t <= now]
            due[:] = [t for t in due if t > now]
            nxt = min(due) - now if due else None
            if nxt is None:
                wake.clear()
        if ready:
            r = subprocess.run([sys.executable, str(HERE / "sync.py"), site], capture_output=True, text=True, timeout=180)
            print((r.stdout + r.stderr).strip(), flush=True)
        if nxt is not None:
            time.sleep(nxt)


def handler(secret):
    class H(BaseHTTPRequestHandler):
        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            if self.path != "/hook" or n > MAX_BODY:
                return self.reply(404 if self.path != "/hook" else 413)
            body = self.rfile.read(n)
            if not valid(secret, body, self.headers.get("X-Hub-Signature-256")):
                return self.reply(401)
            event = self.headers.get("X-GitHub-Event")
            if event == "release":
                with lock:
                    due.extend(time.monotonic() + d for d in DELAYS)
                wake.set()
                print("release event: sync queued", flush=True)
                return self.reply(202)
            self.reply(200 if event == "ping" else 204)

        def reply(self, code):
            self.send_response(code)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *a):
            pass
    return H


if __name__ == "__main__":
    secret = Path(sys.argv[1]).read_text().strip().encode()
    if len(secret) < 32:
        raise SystemExit("secret too short")
    threading.Thread(target=worker, args=(sys.argv[2],), daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", 8090), handler(secret)).serve_forever()
