"""Resolve and verify official release material, then pass it to isolated QA jobs."""
import errno
import fcntl
import hashlib
import json
import os
import shutil
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

PRODUCT = "MikeBild/subkit"
ENGINE = "mikebild/subkit"
ENGINE_NAMES = (ENGINE, "ghcr.io/" + ENGINE)

RUNTIME = Path(os.environ.get("QA_RUNTIME", ".runtime"))
EVIDENCE = RUNTIME / "evidence"
CLI_AND_COMPOSE = ("docker-compose.yml", "subkit-linux-x64", "subkit-darwin-arm64")
DESKTOP = ("subkit-desktop-mac-arm64.dmg", "latest-mac.yml")
MANIFESTS = ("SHA256SUMS", "SHA256SUMS-desktop")
DESKTOP_MANIFEST = ("SHA256SUMS-desktop", "SHA256SUMS-desktop.sig")
# Seconds between looks at a running Desktop upload, 5 minutes in total. v14.20.0 needed
# 2 min 15 s from the Desktop manifest to the Mac archive.
DESKTOP_DELAYS = (5, 10, 15, 30, 60, 60, 60, 60)


def selects_engine(compose, version):
    lines = [line.strip() for line in compose.splitlines()]
    return any("${SUBKIT_IMAGE:-" + name + ":${SUBKIT_IMAGE_TAG:-" + version + "}}" in compose
               or f"image: {name}:{version}" in lines for name in ENGINE_NAMES)


class _DropAuthOnHostChange(HTTPRedirectHandler):
    """Registry blobs redirect to a signed CDN URL. urllib would forward the registry
    bearer token there; signed storage rejects a second auth mechanism with HTTP 400
    (hosted run 45406306658) and must never receive the token anyway."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None and urlsplit(newurl).hostname != urlsplit(req.full_url).hostname:
            for name in ("Authorization", "authorization"):
                new.headers.pop(name, None)
                new.unredirected_hdrs.pop(name, None)
        return new


_opener = build_opener(_DropAuthOnHostChange)


def fetch(url, headers=None):
    return _opener.open(Request(url, headers=headers or {}), timeout=60)


def api(path):
    token = os.environ.get("GH_TOKEN")
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    with fetch(f"https://api.github.com/repos/{PRODUCT}/{path}", headers) as response:
        return json.load(response)


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            value.update(block)
    return "sha256:" + value.hexdigest()


def materialize(source, target):
    """Copy a verified cache entry so a suite cannot mutate the shared cache."""
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        target.unlink()
    shutil.copyfile(source, target)


def download_direct(tag, name, expected, target):
    url = f"https://github.com/{PRODUCT}/releases/download/{quote(tag, safe='')}/{quote(name, safe='')}"
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".partial")
    digest_value = hashlib.sha256()
    # Write the final file only once its full digest matches.
    try:
        with fetch(url) as source, partial.open("wb") as destination:
            for block in iter(lambda: source.read(1024 * 1024), b""):
                digest_value.update(block)
                destination.write(block)
        if f"sha256:{digest_value.hexdigest()}" != expected:
            raise ValueError(f"SHA-256 mismatch for {name}")
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)


def download(tag, name, expected, target):
    """Fetch a signed asset once into an explicitly runner-owned cache.

    QA_RELEASE_CACHE is intentionally opt-in: ordinary release verification has
    unchanged semantics. A flock plus atomic rename protects concurrently-started
    suites, and every cache hit is rehashed before use.
    """
    cache_root = os.environ.get("QA_RELEASE_CACHE")
    if not cache_root:
        return download_direct(tag, name, expected, target)
    cache = Path(cache_root)
    cache.mkdir(parents=True, exist_ok=True)
    cached = cache / name
    lock_path = cache / (name + ".lock")
    with lock_path.open("a+") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        try:
            if not cached.is_file() or digest(cached) != expected:
                sizes = json.loads(os.environ.get("QA_RELEASE_ASSET_SIZES", "{}"))
                expected_size = sizes.get(name)
                if type(expected_size) is int and expected_size >= 0:
                    available = shutil.disk_usage(cache).free
                    if available < expected_size:
                        capacity = Path(os.environ.get("QA_RELEASE_CAPACITY_NOTE", cache / (name + ".capacity.json")))
                        capacity.parent.mkdir(parents=True, exist_ok=True)
                        partial = capacity.with_suffix(".partial")
                        partial.write_text(json.dumps({"asset": name, "required_bytes": expected_size,
                                                       "available_bytes": available}, sort_keys=True))
                        partial.replace(capacity)
                        raise OSError(errno.ENOSPC, "No space left on device for runner-owned release asset")
                cached.unlink(missing_ok=True)
                download_direct(tag, name, expected, cached)
            if cached.resolve() != target.resolve():
                materialize(cached, target)
        finally:
            fcntl.flock(lock.fileno(), fcntl.LOCK_UN)

def record(metadata):
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "release.json").write_text(json.dumps(metadata, indent=2) + "\n")
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary, "a") as stream:
            stream.write("### SubKit release under test\n\n```json\n" +
                         json.dumps(metadata, indent=2) + "\n```\n")


def engine_image(version):
    query = urlencode({"service": "registry.docker.io", "scope": f"repository:{ENGINE}:pull"})
    with fetch(f"https://auth.docker.io/token?{query}") as response:
        token = json.load(response)["token"]
    accept = ", ".join(("application/vnd.oci.image.index.v1+json",
                        "application/vnd.docker.distribution.manifest.list.v2+json",
                        "application/vnd.oci.image.manifest.v1+json",
                        "application/vnd.docker.distribution.manifest.v2+json"))
    registry = f"https://registry-1.docker.io/v2/{ENGINE}"
    headers = {"Authorization": f"Bearer {token}", "Accept": accept}

    def manifest(ref):
        with fetch(f"{registry}/manifests/{ref}", headers) as response:
            raw = response.read()
            digest = "sha256:" + hashlib.sha256(raw).hexdigest()
            if digest != response.headers.get("Docker-Content-Digest"):
                raise ValueError("Registry manifest digest mismatch")
            return json.loads(raw), digest

    index, digest = manifest(version)
    if "manifests" in index:
        amd64 = next(entry for entry in index["manifests"] if
                     entry.get("platform") == {"os": "linux", "architecture": "amd64"})
        image, platform_digest = manifest(amd64["digest"])
        if platform_digest != amd64["digest"]:
            raise ValueError("Registry platform manifest digest mismatch")
    else:
        image, platform_digest = index, digest
    config_digest = image["config"]["digest"]
    with fetch(f"{registry}/blobs/{config_digest}", headers) as response:
        raw = response.read()
    if "sha256:" + hashlib.sha256(raw).hexdigest() != config_digest:
        raise ValueError("Registry config digest mismatch")
    config = json.loads(raw)
    if (config["os"], config["architecture"]) != ("linux", "amd64"):
        raise ValueError("Engine image must support linux/amd64")
    return f"{ENGINE}:{version}@{digest}", platform_digest, config_digest, config["config"].get("Labels") or {}


def compose_pull_reference(compose, version, image):
    """Use the published engine registry only when it serves the verified index."""
    ghcr = "ghcr.io/" + ENGINE
    if ghcr not in compose:
        return image
    try:
        # Parse the signed document as data. Do not interpolate runner variables.
        selected = subprocess.run(
            ["bun", "-e", "const image=Bun.YAML.parse(await Bun.stdin.text())?.services?.engine?.image;"
             "if(typeof image==='string')process.stdout.write(image)"],
            input=compose.encode(), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            timeout=10, check=True).stdout.decode()
        if selected not in (f"{ghcr}:{version}", "${SUBKIT_IMAGE:-" + ghcr + ":${SUBKIT_IMAGE_TAG:-" + version + "}}"):
            return image
        candidate = "ghcr.io/" + image
        raw = subprocess.run(
            ["docker", "buildx", "imagetools", "inspect", "--raw", candidate],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30, check=True).stdout
    except (OSError, subprocess.SubprocessError):
        return image
    if image != f"{ENGINE}:{version}@sha256:{hashlib.sha256(raw).hexdigest()}":
        raise ValueError("Published engine manifest differs from the verified release digest")
    return candidate


def release_assets(metadata):
    tag = metadata["tag"]
    release = api(f"releases/{metadata['release_id']}")
    if (release["draft"] or release["tag_name"] != tag or
            release["published_at"] != metadata["published_at"]):
        raise ValueError("Release metadata changed since discovery")
    obj = api(f"git/ref/tags/{quote(tag, safe='')}")["object"]
    while obj["type"] == "tag":
        obj = api(f"git/tags/{obj['sha']}")["object"]
    if (obj["type"], obj["sha"]) != ("commit", metadata["product_commit"]):
        raise ValueError("Release tag commit changed since discovery")
    assets = {}
    asset_sizes = {}
    for page in range(1, 1000):
        current = api(f"releases/{metadata['release_id']}/assets?per_page=100&page={page}")
        for asset in current:
            assets[asset["name"]] = asset.get("digest")
            size = asset.get("size")
            if type(size) is not int or size < 0:
                raise ValueError(f"Published asset has invalid size: {asset['name']}")
            asset_sizes[asset["name"]] = size
        if len(current) < 100:
            break
    return assets, asset_sizes


def next_desktop_assets(metadata, delays, problem):
    """Read the assets again after the next delay; end with the problem when none is left."""
    delay = next(delays, None)
    if delay is None:
        raise ValueError(problem)
    time.sleep(delay)
    return release_assets(metadata)


def await_desktop_manifest(metadata, delays, assets, asset_sizes):
    """A release may ship without a Desktop build (v13.0.2), so only a started upload is worth a wait."""
    while missing := [name for name in DESKTOP_MANIFEST if assets.get(name) is None]:
        problem = f"{metadata['tag']} ships no signed Desktop build, missing {missing[0]}"
        if not any(name.startswith("subkit-desktop-") or name in DESKTOP_MANIFEST for name in assets):
            raise ValueError(problem)
        assets, asset_sizes = next_desktop_assets(metadata, delays, problem)
    return assets, asset_sizes


def check_entries(metadata, manifest, entries, verified, assets, asset_sizes, delays):
    # The desktop job uploads signed manifests alongside binaries, then updater
    # metadata. Only missing desktop digests can be pending publication.
    while True:
        for name, digest in verified.items():
            if assets.get(name) != digest:
                raise ValueError(f"Signed checksum disagrees with GitHub for {name}")
        missing = []
        for name, digest in entries.items():
            if assets.get(name) is None and manifest == "SHA256SUMS-desktop":
                missing.append(name)
            elif assets.get(name) != digest:
                raise ValueError(f"Signed checksum disagrees with GitHub for {name}")
        if not missing:
            return assets, asset_sizes
        assets, asset_sizes = next_desktop_assets(
            metadata, delays, f"Desktop publication incomplete, missing GitHub digest for {missing[0]}")


def resolve(metadata, *, native_only=False):
    record(metadata)
    tag = metadata["tag"]
    version = tag.removeprefix("v")
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:[-.][0-9A-Za-z.-]+)?", version):
        raise ValueError("Release tag does not map to a supported SubKit version")
    assets, asset_sizes = release_assets(metadata)
    verified = {}
    # The Desktop files upload minutes after the Linux files. Only native (Desktop)
    # resolution waits for them and checks them.
    delays = iter(DESKTOP_DELAYS)
    if native_only:
        assets, asset_sizes = await_desktop_manifest(metadata, delays, assets, asset_sizes)
    has_desktop = all(name in assets for name in DESKTOP_MANIFEST)
    for manifest, required in zip(MANIFESTS if native_only else MANIFESTS[:1], (CLI_AND_COMPOSE, DESKTOP)):
        for name in (manifest, manifest + ".sig"):
            download(tag, name, assets.get(name), EVIDENCE / name)
            verified[name] = assets[name]
        subprocess.run(["openssl", "pkeyutl", "-verify", "-pubin", "-inkey", os.environ.get("QA_RELEASE_PUBLIC_KEY", "qa/release-public-key.pem"),
                        "-rawin", "-in", str(EVIDENCE / manifest),
                        "-sigfile", str(EVIDENCE / (manifest + ".sig"))], check=True)
        entries = {}
        for line in (EVIDENCE / manifest).read_text().splitlines():
            match = re.fullmatch(r"([a-f0-9]{64}) [ *]([A-Za-z0-9_.-]+)", line)
            if not match or match[2] in entries:
                raise ValueError(f"Invalid entry in {manifest}")
            digest, name = match.groups()
            entries[name] = f"sha256:{digest}"
        for name in required:
            if name not in entries:
                raise ValueError(f"{name} missing from signed {manifest}")
        assets, asset_sizes = check_entries(metadata, manifest, entries, verified, assets, asset_sizes, delays)
        verified.update(entries)

    for name in ("docker-compose.yml", "latest-mac.yml") if native_only else ("docker-compose.yml",):
        download(tag, name, verified[name], EVIDENCE / name)
    if native_only:
        updater = (EVIDENCE / "latest-mac.yml").read_text()
        if not re.search(r"(?m)^version: " + re.escape(version) + r"$", updater):
            raise ValueError("Desktop updater version differs from release tag")
    compose = (EVIDENCE / "docker-compose.yml").read_text()
    if not selects_engine(compose, version):
        raise ValueError("Released Compose does not select the expected engine version")
    metadata.update(version=version, asset_digests=verified,
                    asset_sizes={name: asset_sizes[name] for name in verified})
    if native_only:
        metadata["artifact_scope"] = "native-macos"
    else:
        image, platform_digest, config_digest, labels = engine_image(version)
        if labels.get("org.opencontainers.image.revision", metadata["product_commit"]) != metadata["product_commit"]:
            raise ValueError("Registry engine revision differs from release commit")
        if labels.get("org.opencontainers.image.version", version).removeprefix("v") != version:
            raise ValueError("Registry engine version differs from release tag")
        metadata.update(engine_image=compose_pull_reference(compose, version, image),
                        engine_linux_amd64_digest=platform_digest, engine_config_digest=config_digest,
                        engine_revision_label=labels.get("org.opencontainers.image.revision"))
    record(metadata)
    with open(os.environ["GITHUB_OUTPUT"], "a") as stream:
        stream.write(f"release={json.dumps(metadata, separators=(',', ':'))}\n")
        # Not part of the metadata: it can change while the Desktop files upload.
        stream.write(f"desktop={'true' if has_desktop else 'false'}\n")


def resolve_latest():
    """Resolve the latest published stable release without watcher claim state."""
    resolve_published(api("releases/latest"))


def resolve_published(release, *, native_only=False):
    if release.get("draft") or release.get("prerelease"):
        raise ValueError("GitHub release is not a published stable release")
    tag = release.get("tag_name")
    if not isinstance(tag, str) or not tag.startswith("v"):
        raise ValueError("GitHub release has no version tag")
    obj = api(f"git/ref/tags/{quote(tag, safe='')}")["object"]
    while obj["type"] == "tag":
        obj = api(f"git/tags/{obj['sha']}")["object"]
    if obj["type"] != "commit":
        raise ValueError("Release tag does not resolve to a commit")
    resolve({"release_id": release["id"], "tag": tag,
             "published_at": release["published_at"], "product_commit": obj["sha"]}, native_only=native_only)


def prepare(metadata):
    record(metadata)
    with open(os.environ["GITHUB_ENV"], "a") as stream:
        stream.write(f"QA_RELEASE_TAG={metadata['tag']}\nQA_VERSION={metadata['version']}\n")
        if metadata.get("artifact_scope") != "native-macos":
            stream.write(f"SUBKIT_IMAGE={metadata['engine_image']}\n")


def main_subject():
    path = os.environ.get("QA_SUBJECT")
    if not path:
        return None
    metadata = json.loads(Path(path).read_text())
    return metadata if metadata.get("subject") == "main" else None


def serve_main_subject(metadata, command, argv):
    assets = Path(metadata["assets_dir"])
    if command.startswith("resolve"):
        record(metadata)
        for name in ("docker-compose.yml", "SHA256SUMS", "SHA256SUMS.sig"):
            shutil.copyfile(assets / name, EVIDENCE / name)
        with open(os.environ["GITHUB_OUTPUT"], "a") as stream:
            stream.write(f"release={json.dumps(metadata, separators=(',', ':'))}\n")
    elif command == "prepare":
        prepare(metadata)
    elif command == "download":
        name = argv[2]
        expected = metadata["asset_digests"].get(name)
        if not expected:
            raise ValueError(f"{name} is not part of the main subject")
        RUNTIME.mkdir(parents=True, exist_ok=True)
        materialize(assets / name, RUNTIME / name)
        if digest(RUNTIME / name) != expected:
            raise ValueError(f"{name} differs from the main subject digest")
    else:
        raise ValueError(f"Unknown release command: {command}")


if __name__ == "__main__":
    command = sys.argv[1]
    if (subject := main_subject()) is not None:
        serve_main_subject(subject, command, sys.argv)
        sys.exit(0)
    if command == "resolve-native":
        release_path = f"releases/tags/{quote(sys.argv[2], safe='')}" if len(sys.argv) > 2 else "releases/latest"
        resolve_published(api(release_path), native_only=True)
    elif command == "resolve-latest":
        resolve_latest()
    elif command == "resolve-tag":
        resolve_published(api(f"releases/tags/{quote(sys.argv[2], safe='')}"))
    else:
        target = json.loads(os.environ["QA_RELEASE"])
        if command == "resolve":
            resolve(target)
        elif command == "prepare":
            prepare(target)
        elif command == "download":
            name = sys.argv[2]
            if name not in CLI_AND_COMPOSE + DESKTOP + ("engine_linux_x64",):
                raise ValueError(f"Unexpected QA asset: {name}")
            download(target["tag"], name, target["asset_digests"][name], RUNTIME / name)
        else:
            raise ValueError(f"Unknown release command: {command}")
