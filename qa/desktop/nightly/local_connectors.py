"""A pair of loopback services for Desktop, with a per-run mkcert CA outside evidence."""
from contextlib import ExitStack, contextmanager
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import socket
import ssl
import subprocess
import tempfile
import threading
from urllib.request import urlopen

from receiver import Journal, QuickServer, make_handler


# Release asset for the hosted arm64 macOS runner; a system installation is also supported.
MKCERT_URL = "https://github.com/FiloSottile/mkcert/releases/download/v1.4.4/mkcert-v1.4.4-darwin-arm64"
MKCERT_SHA256 = "c8af0df44bce04359794dad8ea28d750437411d632748049d08644ffb66a60c6"


def mkcert_binary(private: Path) -> str:
    installed = shutil.which("mkcert")
    if installed:
        return installed
    if (platform.system(), platform.machine()) != ("Darwin", "arm64"):
        raise FileNotFoundError("the localhost TLS fixture needs mkcert")
    with urlopen(MKCERT_URL, timeout=30) as response:
        binary = response.read(8 * 1024 * 1024)
    if hashlib.sha256(binary).hexdigest() != MKCERT_SHA256:
        raise OSError("mkcert release asset digest mismatch")
    tool = private / "mkcert"
    tool.write_bytes(binary)
    tool.chmod(0o700)
    return str(tool)


class IPv6Server(QuickServer):
    address_family = socket.AF_INET6


@contextmanager
def serve(work: Path):
    with ExitStack() as stack:
        private = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix="subkit-qa-cert-")))
        ca = private / "ca"
        ca.mkdir(mode=0o700)
        cert, key = private / "localhost.pem", private / "localhost-key.pem"
        subprocess.run([mkcert_binary(private), "-cert-file", str(cert), "-key-file", str(key), "localhost"],
                       env={**os.environ, "CAROOT": str(ca)}, capture_output=True, check=True, timeout=30)
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(cert, key)
        journal = Journal(work / "receiver-journal.jsonl")
        mapping = {"ca_pem": (ca / "rootCA.pem").read_text().strip()}
        handler = make_handler("local-connector", {}, None, journal)
        for scheme in ("http", "https"):
            port = 0
            for server_class, host in ((QuickServer, "127.0.0.1"), (IPv6Server, "::1")):
                server = server_class((host, port), handler)
                stack.callback(server.server_close)
                port = server.server_port
                if scheme == "https":
                    server.socket = tls.wrap_socket(server.socket, server_side=True)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                stack.callback(thread.join)
                stack.callback(server.shutdown)
            mapping[scheme + "_origin"] = f"{scheme}://localhost:{port}"
        yield mapping


def engine_requests(log: Path, started: str, finished: str) -> list[dict]:
    rows = []
    if not log.is_file():
        return rows
    with log.open(errors="replace") as stream:
        for line in stream:
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if not isinstance(event, dict) or event.get("action") != "request.completed":
                continue
            if event.get("method") != "POST" or not re.search(r"/v1/connectors(?:/[^/]+/test)?$", event.get("path", "")):
                continue
            if started <= event.get("ts", "") <= finished:
                rows.append({k: event[k] for k in ("ts", "method", "path", "trace_id", "execution_id") if k in event})
                rows[-1]["status"] = event.get("status", event.get("status_code"))
    return rows
