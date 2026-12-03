"""Bounded identity checks for Desktop startup logs."""
import hashlib
import stat as stat_module
from pathlib import Path


def root_identity(log_dir: Path):
    if log_dir.is_symlink():
        raise ValueError("unsafe Desktop log directory")
    try:
        info = log_dir.lstat()
    except FileNotFoundError:
        return None
    if not stat_module.S_ISDIR(info.st_mode):
        raise ValueError("unsafe Desktop log directory")
    return [info.st_dev, info.st_ino]


def boundary_digest(handle, size):
    start = max(0, size - 4096)
    handle.seek(start)
    fragment = handle.read(size - start)
    if len(fragment) != size - start:
        raise ValueError("Desktop log changed while reading")
    return hashlib.sha256(fragment).hexdigest()


