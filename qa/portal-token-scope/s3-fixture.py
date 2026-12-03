#!/usr/bin/env python3
"""Small isolated S3-compatible fixture for server-mode black-box journeys."""

import hashlib
import json
import os
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

HOST = "127.0.0.1"
PORT = int(os.environ["QA_S3_PORT"])
LOG = Path(os.environ["QA_S3_LOG"])
OBJECTS: dict[str, bytes] = {}


def stamp():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class Handler(BaseHTTPRequestHandler):
    server_version = "qa-s3/1"

    def log_message(self, *_):
        return

    def record(self, status, size=0):
        with LOG.open("a") as stream:
            stream.write(json.dumps({"ts": stamp(), "method": self.command, "path": self.path, "status": status, "bytes": size}) + "\n")

    def send(self, status, body=b"", content_type="application/xml"):
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(body)))
        self.send_header("x-amz-request-id", "qa-s3-request")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)
        self.record(status, len(body))

    def key(self):
        path = urlsplit(self.path).path
        prefix = "/subkit/"
        return path[len(prefix):] if path.startswith(prefix) else ""

    def do_HEAD(self):
        key = self.key()
        if not key:
            return self.send(200)
        if key not in OBJECTS:
            return self.send(404, b"<Error><Code>NoSuchKey</Code></Error>")
        self.send_response(200)
        self.send_header("content-length", str(len(OBJECTS[key])))
        self.send_header("etag", hashlib.md5(OBJECTS[key]).hexdigest())
        self.end_headers()
        self.record(200)

    def do_PUT(self):
        key = self.key()
        length = int(self.headers.get("content-length", "0"))
        body = self.rfile.read(length) if length else b""
        if key:
            OBJECTS[key] = body
        self.send_response(200)
        self.send_header("etag", hashlib.md5(body).hexdigest())
        self.send_header("content-length", "0")
        self.end_headers()
        self.record(200)

    def do_GET(self):
        key = self.key()
        query = urlsplit(self.path).query
        if not key:
            if "location" in query:
                return self.send(200, b"<LocationConstraint>us-east-1</LocationConstraint>")
            rows = "".join(f"<Contents><Key>{name}</Key><Size>{len(value)}</Size></Contents>" for name, value in OBJECTS.items())
            return self.send(200, ("<ListBucketResult><Name>subkit</Name>" + rows + "</ListBucketResult>").encode())
        if key not in OBJECTS:
            return self.send(404, b"<Error><Code>NoSuchKey</Code></Error>")
        return self.send(200, OBJECTS[key], "application/octet-stream")

    def do_DELETE(self):
        OBJECTS.pop(self.key(), None)
        return self.send(204, b"")

    def do_POST(self):
        return self.send(200, b"<CompleteMultipartUploadResult/>")


LOG.parent.mkdir(parents=True, exist_ok=True)
ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
