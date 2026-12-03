#!/usr/bin/env python3
"""A tiny loopback HTTP endpoint over latest.json, for bots that would rather fetch than shell out.

  python3 serve.py                       # 127.0.0.1:8765
  python3 serve.py --port 9000 --token s3cret

  GET /context   -> text/plain  the [位置] / [天气] lines (204 when location is switched off)
  GET /latest    -> application/json  {"context": "...", "snapshot": {...}}
  GET /health    -> {"ok": true}

With --token, requests must carry ``Authorization: Bearer <token>`` or ``?token=<token>``.
Stdlib only. Binds loopback by default; put it behind your own proxy if it must leave the machine.
"""
from __future__ import annotations

import argparse
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import context as ctx


def make_handler(mod, token: str | None):
    class Handler(BaseHTTPRequestHandler):
        server_version = "Hereabouts/1.0"

        def _send(self, code: int, body: bytes = b"", ctype: str = "text/plain; charset=utf-8") -> None:
            self.send_response(code)
            if body:
                self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if body:
                self.wfile.write(body)

        def _authorized(self, url) -> bool:
            if not token:
                return True
            header = self.headers.get("Authorization", "")
            given = header[7:] if header.startswith("Bearer ") else (parse_qs(url.query).get("token") or [""])[0]
            return given == token

        def do_GET(self) -> None:  # noqa: N802 - http.server API
            url = urlparse(self.path)
            if url.path == "/health":
                return self._send(200, b'{"ok": true}', "application/json")
            if not self._authorized(url):
                return self._send(401, b"unauthorized\n")
            if url.path not in ("/context", "/latest"):
                return self._send(404, b"not found\n")
            out = ctx.build(mod)
            if url.path == "/latest":
                return self._send(200, json.dumps(out, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")
            if not out["context"]:
                return self._send(204)
            return self._send(200, (out["context"] + "\n").encode("utf-8"))

        def log_message(self, fmt, *args):  # quiet: no paths or tokens in logs
            pass

    return Handler


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--token", default=None, help="require Authorization: Bearer <token> (or ?token=)")
    ap.add_argument("--config"); ap.add_argument("--latest"); ap.add_argument("--places")
    a = ap.parse_args(argv)
    mod = ctx.load_formatter(a.config, a.latest, a.places)
    httpd = ThreadingHTTPServer((a.host, a.port), make_handler(mod, a.token))
    print(f"hereabouts serving on http://{a.host}:{a.port}  (/context, /latest, /health)", file=sys.stderr)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
