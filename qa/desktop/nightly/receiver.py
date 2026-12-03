#!/usr/bin/env python3
"""Controlled loopback HTTP receiver for the nightly Desktop journeys.

It is an independent oracle for what the signed Desktop app sent: every
request is journaled with a UTC timestamp, method, path (query removed),
status and whether the answer came from the recorded upstream.

Modes (one per journey, fixed before the run):
  silent      answer nothing useful; used to prove that no request arrived
  not-subkit  every path answers 404 with an HTML body
  fixture     serve the descriptor and invitation preview given in --fixture
  proxy       forward GET /.well-known/service-descriptor.json and
              POST /v1/identity/invites/preview to --upstream (a real SubKit
              server), journal the upstream status; other paths answer a
              small fixture page

The receiver is not the Engine. Journal rows are labelled `receiver` or
`upstream` so reports never present them as Engine log lines.
"""
import argparse
import json
import socket
import socketserver
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DESCRIPTOR_PATH = "/.well-known/service-descriptor.json"
INVITE_PREVIEW_PATH = "/v1/identity/invites/preview"
PROXIED = {("GET", DESCRIPTOR_PATH), ("POST", INVITE_PREVIEW_PATH)}
MAX_BODY = 64 * 1024
# Query values that are safe to journal; every other parameter keeps only its name.
PUBLIC_QUERY_VALUES = {"code_challenge_method", "redirect_uri", "app_version"}


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Journal:
    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("")

    def write(self, row: dict):
        with self.lock, self.path.open("a") as stream:
            stream.write(json.dumps(row, sort_keys=True) + "\n")


def read_journal(path: Path):
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def make_handler(mode: str, fixture: dict, upstream: str | None, journal: Journal):
    class Handler(BaseHTTPRequestHandler):
        server_version = "subkit-qa-receiver"
        sys_version = ""

        def log_message(self, *_):
            return

        def _body(self):
            length = int(self.headers.get("content-length") or 0)
            return self.rfile.read(min(length, MAX_BODY)) if length else b""

        def _send(self, status: int, body: bytes, content_type: str):
            # Journal before answering, so a reader never misses a request it already got a reply for.
            row = getattr(self, "_row", None)
            if row is not None and "status" not in row:
                row["status"] = status
                journal.write(row)
            self.send_response(status)
            self.send_header("content-type", content_type)
            self.send_header("content-length", str(len(body)))
            self.send_header("cache-control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, status: int, payload):
            self._send(status, json.dumps(payload).encode(), "application/json")

        def _page(self, status: int):
            self._send(status, b"<!doctype html><title>QA receiver</title><p>QA receiver page</p>", "text/html")

        def _handle(self, method: str):
            path = self.path.split("?", 1)[0].split("#", 1)[0]
            request_body = self._body() if method == "POST" else b""
            row = {"at": utc_now(), "method": method, "path": path, "source": "receiver", "mode": mode}
            if mode == "local-connector":
                row["scheme"] = "https" if isinstance(self.connection, ssl.SSLSocket) else "http"
            self._row = row
            if "?" in self.path:
                pairs = urllib.parse.parse_qsl(self.path.split("?", 1)[1].split("#", 1)[0], keep_blank_values=True)
                row["query"] = {"keys": sorted({name for name, _ in pairs}),
                                **{name: value for name, value in pairs if name in PUBLIC_QUERY_VALUES}}
            status = 404
            try:
                if mode == "proxy" and upstream and (method, path) in PROXIED:
                    row["source"] = "upstream"
                    request = urllib.request.Request(upstream + path, data=request_body or None, method=method,
                                                     headers={"accept": "application/json",
                                                              "content-type": "application/json",
                                                              "user-agent": "subkit-qa-receiver"})
                    try:
                        with urllib.request.urlopen(request, timeout=12) as response:
                            status, payload = response.status, response.read(MAX_BODY)
                    except urllib.error.HTTPError as error:
                        status, payload = error.code, error.read(MAX_BODY)
                    except (urllib.error.URLError, TimeoutError, socket.timeout) as error:
                        row["upstream_error"] = type(error).__name__
                        status, payload = 502, b"{}"
                    if path == INVITE_PREVIEW_PATH:
                        try:
                            row["code"] = json.loads(payload).get("code")
                        except (ValueError, AttributeError):
                            pass
                    self._send(status, payload, "application/json")
                elif mode == "local-connector" and method == "GET" and path == "/":
                    self._json(200, {"service": "Desktop QA"})
                elif mode == "fixture" and method == "GET" and path == DESCRIPTOR_PATH and "descriptor" in fixture:
                    status = 200
                    self._json(status, fixture["descriptor"])
                elif mode == "fixture" and method == "POST" and path == INVITE_PREVIEW_PATH and "invite" in fixture:
                    status = int(fixture["invite"]["status"])
                    row["code"] = fixture["invite"].get("body", {}).get("code")
                    self._json(status, fixture["invite"].get("body", {}))
                elif mode in ("fixture", "proxy") and method == "GET":
                    status = 200
                    self._page(status)
                else:
                    status = 404
                    self._page(status)
            finally:
                if "status" not in row:
                    row["status"] = status
                    journal.write(row)

        def do_GET(self):
            self._handle("GET")

        def do_POST(self):
            self._handle("POST")

        def do_HEAD(self):
            self._handle("HEAD")

    return Handler


class QuickServer(ThreadingHTTPServer):
    """HTTPServer.server_bind resolves the bind address with getfqdn, which can
    stall for a minute on hosted runners for 0.0.0.0. The name is never used."""

    def server_bind(self):
        socketserver.TCPServer.server_bind(self)
        self.server_name = "localhost"
        self.server_port = self.server_address[1]


def serve(mode, journal_path, port_file, host="127.0.0.1", fixture=None, upstream=None):
    journal = Journal(Path(journal_path))
    server = QuickServer((host, 0), make_handler(mode, fixture or {}, upstream, journal))
    server.daemon_threads = True
    Path(port_file).write_text(str(server.server_address[1]))
    return server


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=("silent", "not-subkit", "fixture", "proxy"), required=True)
    parser.add_argument("--journal", required=True)
    parser.add_argument("--port-file", required=True)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--fixture")
    parser.add_argument("--upstream")
    parser.add_argument("--lifetime", type=float, default=600)
    args = parser.parse_args()
    fixture = json.loads(Path(args.fixture).read_text()) if args.fixture else {}
    server = serve(args.mode, args.journal, args.port_file, args.host, fixture, args.upstream)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    deadline = time.monotonic() + args.lifetime
    try:
        while time.monotonic() < deadline:
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
