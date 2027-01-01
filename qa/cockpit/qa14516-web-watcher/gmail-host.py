#!/usr/bin/env python3
"""Runs the disposable Engine where gmail.googleapis.com is the synthetic mailbox.

  gmail-host.py --probe                                         exit 0 when this host allows it
  gmail-host.py --mailbox PORT --provider PORT -- COMMAND ...   run COMMAND

COMMAND gets its own user, mount and network namespace (no root, nothing changes on the host). In there /etc/hosts
names gmail.googleapis.com, port 443 of that address is relayed to the mailbox on the host's loopback PORT, and the
only other ways out are the database (DATABASE_URL), the object store (OBJECT_STORAGE_ENDPOINT) and the synthetic AI
provider. There is no route to the internet, so a mail can never reach the real Gmail. The Engine's own PORT stays
reachable on the host's loopback. The Engine itself is unchanged: it resolves the name, checks the address and verifies
the certificate as in production.
"""
import asyncio
import ctypes
import fcntl
import ipaddress
import os
import signal
import socket
import struct
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit

GMAIL = "gmail.googleapis.com"
LIBC = ctypes.CDLL(None, use_errno=True)
CLONE_NEWNS, CLONE_NEWUSER, CLONE_NEWNET = 0x00020000, 0x10000000, 0x40000000
MS_BIND, MS_REC_PRIVATE = 0x1000, 0x44000
PR_SET_PDEATHSIG = 1
SIOCSIFFLAGS, SIOCSIFADDR = 0x8914, 0x8916
DEFAULT_PORTS = {"http": 80, "https": 443, "postgres": 5432, "postgresql": 5432}


def checked(result, what):
    if result != 0:
        raise OSError(ctypes.get_errno(), f"{what}: {os.strerror(ctypes.get_errno())}")


def endpoints(mailbox, provider, env):
    """(inner address, port, host name or None, host-side target) of every way out."""
    rows = [("10.77.0.1", 443, GMAIL, ("127.0.0.1", mailbox)), ("127.0.0.1", provider, None, ("127.0.0.1", provider))]
    for name in ("DATABASE_URL", "OBJECT_STORAGE_ENDPOINT"):
        if not env.get(name):
            continue
        url = urlsplit(env[name])
        port = url.port or DEFAULT_PORTS[url.scheme]
        target = (url.hostname, port)
        try:
            address = ipaddress.IPv4Address(url.hostname)
            row = ("127.0.0.1" if address.is_loopback else str(address), port, None, target)
        except ValueError:
            row = ("127.0.0.1", port, None, target) if url.hostname == "localhost" else (f"10.77.0.{len(rows) + 1}", port, url.hostname, target)
        if row not in rows:
            rows.append(row)
    return rows


def enter_namespaces(addresses, hosts_file):
    uid, gid = os.getuid(), os.getgid()
    checked(LIBC.unshare(CLONE_NEWUSER | CLONE_NEWNS | CLONE_NEWNET), "unshare")
    for path, value in (("setgroups", "deny"), ("uid_map", f"{uid} {uid} 1"), ("gid_map", f"{gid} {gid} 1")):
        with open(f"/proc/self/{path}", "w", encoding="ascii") as file:
            file.write(value)
    checked(LIBC.mount(None, b"/", None, MS_REC_PRIVATE, None), "private mounts")
    checked(LIBC.mount(hosts_file.encode(), b"/etc/hosts", None, MS_BIND, None), "hosts file")
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as control:
        for index, address in enumerate(["127.0.0.1", *(row for row in addresses if row != "127.0.0.1")]):
            name = b"lo" if index == 0 else b"lo:%d" % index
            fcntl.ioctl(control, SIOCSIFADDR, struct.pack("16sH2s4s8x", name, socket.AF_INET, b"", socket.inet_aton(address)))
            if index == 0:
                fcntl.ioctl(control, SIOCSIFFLAGS, struct.pack("16sH14x", name, 1))


async def pump(reader, writer):
    try:
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
        writer.write_eof()
    except OSError:
        writer.close()


def relay(connect):
    """A connection handler that joins the accepted connection with the one `connect` opens."""
    async def handle(reader, writer):
        try:
            far_reader, far_writer = await connect()
        except OSError:
            writer.close()
            return
        await asyncio.gather(pump(reader, far_writer), pump(far_reader, writer))
        for side in (writer, far_writer):
            side.close()
    return handle


def tcp(host, port):
    return lambda: asyncio.open_connection(host, port)


def unix(path):
    return lambda: asyncio.open_unix_connection(path)


async def host_side(rows, folder, engine_port, child):
    for index, (_, _, _, target) in enumerate(rows):
        await asyncio.start_unix_server(relay(tcp(*target)), f"{folder}/out{index}")
    await asyncio.start_server(relay(unix(f"{folder}/engine")), "127.0.0.1", engine_port)
    loop = asyncio.get_running_loop()
    for name in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(name, os.kill, child, signal.SIGTERM)
    _, status = await loop.run_in_executor(None, os.waitpid, child, 0)
    return os.waitstatus_to_exitcode(status)


async def engine_side(rows, folder, engine_port, command):
    for index, (address, port, _, _) in enumerate(rows):
        await asyncio.start_server(relay(unix(f"{folder}/out{index}")), address, port)
    await asyncio.start_unix_server(relay(tcp("127.0.0.1", engine_port)), f"{folder}/engine")
    # The mapped user is not root, so the command starts without any capability.
    engine = subprocess.Popen(command, preexec_fn=lambda: LIBC.prctl(PR_SET_PDEATHSIG, signal.SIGTERM))
    loop = asyncio.get_running_loop()
    for name in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(name, engine.terminate)
    return await loop.run_in_executor(None, engine.wait)


def hosts_text(rows):
    names = "".join(f"{address} {name}\n" for address, _, name, _ in rows if name)
    return "127.0.0.1 localhost\n" + names


def run(mailbox, provider, command):
    rows = endpoints(mailbox, provider, os.environ)
    engine_port = int(os.environ["PORT"])
    with tempfile.TemporaryDirectory(prefix="gmail-host-", dir=os.getcwd()) as folder:
        hosts_file = f"{folder}/hosts"
        with open(hosts_file, "w", encoding="ascii") as file:
            file.write(hosts_text(rows))
        parent = os.getpid()
        child = os.fork()
        if child == 0:
            code = 70
            try:
                enter_namespaces(dict.fromkeys(row[0] for row in rows), hosts_file)
                LIBC.prctl(PR_SET_PDEATHSIG, signal.SIGTERM)
                if os.getppid() == parent:
                    code = asyncio.run(engine_side(rows, folder, engine_port, command))
            except Exception as error:  # the launcher reads the cause in the Engine log
                print(f"gmail-host: {error}", file=sys.stderr, flush=True)
            os._exit(code if code >= 0 else 128 - code)
        code = asyncio.run(host_side(rows, folder, engine_port, child))
    return code if code >= 0 else 128 - code


def probe():
    """Opens the address as the run would: names, mounts, an address and port 443."""
    with tempfile.NamedTemporaryFile("w", encoding="ascii") as file:
        rows = endpoints(1, 1, {})
        file.write(hosts_text(rows))
        file.flush()
        try:
            enter_namespaces(dict.fromkeys(row[0] for row in rows), file.name)
            with socket.create_server(("10.77.0.1", 443)), socket.create_connection((GMAIL, 443), 5):
                return 0
        except OSError as error:
            print(error)
            return 1


def main(argv):
    if argv == ["--probe"]:
        return probe()
    if len(argv) < 6 or argv[0] != "--mailbox" or argv[2] != "--provider" or argv[4] != "--":
        print("usage: gmail-host.py --probe | --mailbox PORT --provider PORT -- COMMAND ...", file=sys.stderr)
        return 64
    return run(int(argv[1]), int(argv[3]), argv[5:])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
