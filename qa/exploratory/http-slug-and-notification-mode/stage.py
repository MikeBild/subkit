"""Stage the public release executable in an temporary executable file."""
import os
import subprocess
import sys
import tempfile

with tempfile.TemporaryDirectory(prefix="subkit-http-release-") as assets:
    subprocess.run(["gh", "release", "download", "v13.0.2", "-R", "MikeBild/subkit",
                    "-p", "SHA256SUMS", "-p", "SHA256SUMS.sig",
                    "-p", "docker-compose.yml", "-p", "subkit-clipper.zip", "-D", assets], check=True)
    from pathlib import Path
    binary = Path(assets) / "engine_linux_x64"
    subprocess.run(["curl", "-fsSL", "--max-time", "120",
                    "https://github.com/MikeBild/subkit/releases/download/v13.0.2/engine_linux_x64",
                    "-o", str(binary)], check=True)
    binary.chmod(0o700)
    env = dict(os.environ, QA_SIGNED_ASSETS=assets, QA_ENGINE_MEMFD=str(binary))
    subprocess.run(["bash", "qa/exploratory/http-slug-and-notification-mode/local.sh", sys.argv[1]],
                   env=env, check=True)
