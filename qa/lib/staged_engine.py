"""Run a Linux journey with a signed Engine in an anonymous file descriptor."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def stage_engine(launcher, historical_tag=None, args=None):
    if args is None:
        args = sys.argv[1:]
    local_assets = None
    expected_digest = None
    if args[:1] == ["--subject"]:
        args = args[1:]
        _, reservation = args
        selected = json.loads(os.environ["QA_RELEASE"])
        reserved = json.loads(Path(reservation).read_text())["release"]
        tag = selected["tag"]
        if (tag, selected["product_commit"]) != (reserved["tag"], reserved["commit"]):
            raise ValueError("Selected Engine does not match the journey reservation")
        image = selected["engine_image"]
        expected_digest = selected["asset_digests"]["engine_linux_x64"].removeprefix("sha256:")
        if selected["subject"] == "main":
            local_assets = Path(selected["assets_dir"])

    elif historical_tag is not None:
        tag = historical_tag
        image = f"mikebild/subkit:{tag.removeprefix('v')}"
    else:
        raise ValueError("A runner-selected subject is required")

    with tempfile.TemporaryDirectory(prefix="subkit-staged-release-") as directory:
        assets = local_assets or Path(directory)
        with os.fdopen(os.memfd_create("subkit-signed-engine"), "w+b") as engine:
            if local_assets:
                with (assets / "engine_linux_x64").open("rb") as source:
                    shutil.copyfileobj(source, engine)
                engine.flush()
            else:
                subprocess.run([
                    "gh", "release", "download", tag, "-R", "MikeBild/subkit",
                    "-p", "SHA256SUMS", "-p", "SHA256SUMS.sig", "-p", "docker-compose.yml",
                    "-D", str(assets),
                ], check=True)
                subprocess.run([
                    "curl", "-fsSL", "--max-time", "120",
                    f"https://github.com/MikeBild/subkit/releases/download/{tag}/engine_linux_x64",
                ], stdout=engine, check=True)
            if expected_digest is not None:
                engine_entries = [line.split()[0] for line in (assets / "SHA256SUMS").read_text().splitlines()
                                  if line.split()[1:] == ["engine_linux_x64"]]
                if engine_entries != [expected_digest]:
                    raise ValueError("Staged Engine manifest does not match the selected subject")
            os.fchmod(engine.fileno(), 0o700)
            env = dict(os.environ, QA_SIGNED_ASSETS=str(assets), QA_STAGED_ENGINE_IMAGE=image,
                       QA_ENGINE_MEMFD=f"/proc/{os.getpid()}/fd/{engine.fileno()}")
            subprocess.run(["bash", str(launcher), *args], env=env, check=True)


if __name__ == "__main__":
    stage_engine(Path(sys.argv[1]), args=sys.argv[2:])
