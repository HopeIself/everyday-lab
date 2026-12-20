"""Run one application on a dedicated loopback origin."""
import argparse
import http.server
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APPS = ["foundry", "sorting"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", choices=APPS)
    parser.add_argument("--port", type=int)
    args = parser.parse_args()
    port = args.port or 8311 + APPS.index(args.app)
    folder = (ROOT / args.app).resolve()

    class Handler(http.server.SimpleHTTPRequestHandler):
        extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                          ".mjs": "text/javascript", ".js": "text/javascript",
                          ".wasm": "application/wasm"}

        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=os.fspath(folder), **kwargs)

        def list_directory(self, path):
            self.send_error(403)

        def send_head(self):
            if self.headers.get("Host") not in {f"127.0.0.1:{port}", f"localhost:{port}"}:
                self.send_error(403)
                return
            if not Path(self.translate_path(self.path)).resolve().is_relative_to(folder):
                self.send_error(403)
                return
            return super().send_head()

        def end_headers(self):
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            super().end_headers()

    with http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        print(f"http://127.0.0.1:{port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
