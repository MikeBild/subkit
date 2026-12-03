"""Stage the public release executable in an anonymous RAM file."""
import os
import subprocess
import sys
import tempfile

with tempfile.TemporaryDirectory(prefix="subkit-mcp-release-") as assets:
    subprocess.run(["gh", "release", "download", "v13.0.2", "-R", "MikeBild/subkit",
                    "-p", "SHA256SUMS", "-p", "SHA256SUMS.sig",
                    "-p", "docker-compose.yml", "-p", "subkit-clipper.zip", "-D", assets], check=True)
    fd = os.memfd_create("subkit-signed-engine")
    try:
        subprocess.run(["curl", "-fsSL", "--max-time", "120",
                        "https://github.com/MikeBild/subkit/releases/download/v13.0.2/engine_linux_x64"],
                       stdout=fd, check=True)
        os.fchmod(fd, 0o700)
        env = dict(os.environ, QA_SIGNED_ASSETS=assets, QA_ENGINE_MEMFD=f"/proc/{os.getpid()}/fd/{fd}")
        subprocess.run(["bash", "qa/exploratory/clipper-http-download-release-1302/local.sh", sys.argv[1]],
                       env=env, check=True)
    finally:
        os.close(fd)
