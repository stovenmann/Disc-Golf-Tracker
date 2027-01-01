"""Serve this folder's checks on http://127.0.0.1:8766, compressed.

Run from anywhere:  python test/serve.py   (Ctrl-C stops it)

Python's own file server sends the page as it is, and on Steve's PC local transfers over about 64 KB
often stall partway, which hangs the checks. Compressed, every file is well under that.
"""
import gzip
import http.server
import pathlib
import urllib.parse

ROOT = pathlib.Path(__file__).resolve().parent
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".png": "image/png",
    ".webmanifest": "application/manifest+json",
}


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path).lstrip("/")
        file = (ROOT / path).resolve()
        if ROOT not in file.parents or not file.is_file():  # nothing outside this folder
            self.send_error(404)
            return
        body = file.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", TYPES.get(file.suffix, "application/octet-stream"))
        if file.suffix in (".html", ".js"):
            body = gzip.compress(body, 9)
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    print("serving", ROOT, "on http://127.0.0.1:8766", flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", 8766), Handler).serve_forever()
