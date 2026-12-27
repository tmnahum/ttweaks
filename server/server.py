"""Single-owner encrypted snapshot store. Terminate TLS at a reverse proxy."""
import hashlib
import hmac
import os
import secrets
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if __name__ == "__main__" and sys.argv[1:] == ["init"]:
    os.umask(0o077)
    if Path("password").exists() or Path("verifier").exists():
        sys.exit("Credentials already exist")
    password = secrets.token_urlsafe(32)
    key = hashlib.pbkdf2_hmac("sha256", password.encode(), b"ttweaks-server-v1", 600000, 64)
    Path("password").write_text(password + "\n")
    Path("verifier").write_text(hashlib.sha256(key[:32].hex().encode()).hexdigest())
    sys.exit()

data = Path(os.getenv("DATA", "/data"))
verifier = Path(os.getenv("VERIFIER", "/verifier")).read_text().strip()
snapshot = data / "snapshot"
lock = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body=b"", tag=None):
        self.send_response(code)
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        if tag:
            self.send_header("ETag", tag)
        self.end_headers()
        self.wfile.write(body)

    def handle_backup(self):
        token = self.headers.get("Authorization", "")
        digest = hashlib.sha256(token[7:].encode()).hexdigest()
        if not token.startswith("Bearer ") or not hmac.compare_digest(digest, verifier):
            return self.reply(401)
        if self.path != "/backup":
            return self.reply(404)
        if self.command == "PUT":
            length = self.headers.get("Content-Length", "")
            if not length.isdecimal() or len(length) > 9 or not 28 <= int(length) <= 95000000:
                return self.reply(413)
            body = self.rfile.read(int(length))
            if len(body) != int(length):
                return self.reply(400)
        with lock:
            old = snapshot.read_bytes() if snapshot.exists() else b""
            tag = '"' + hashlib.sha256(old).hexdigest() + '"'
            if self.command == "PUT":
                if self.headers.get("If-Match") != tag:
                    return self.reply(412)
                with tempfile.NamedTemporaryFile(dir=data, delete=False) as f:
                    f.write(body)
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(f.name, snapshot)
        if self.command == "GET":
            return self.reply(200, old, tag)
        self.reply(204)

    do_GET = do_PUT = handle_backup


ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
