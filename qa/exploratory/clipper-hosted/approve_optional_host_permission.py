#!/usr/bin/env python3
"""Observe and, only when unambiguous, press Chrome's real optional-host Allow prompt.

This never changes Chrome policy, extension permissions or storage. It only acts on
a visible, native Chrome dialog whose text names the released extension and the
exact loopback port or the full hostname of the isolated HTTPS fixture.
"""
import json
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

WEB_ROLES = {"document", "document frame", "document web", "web", "html content"}

def classify_loopback_warning(text, host, port):
    # Chromium can display a host-wide warning. Without an exact port the
    # dialog cannot establish the requested origin independently.
    pattern = rf"(?<![a-z0-9.@/-])(?:(https?)://)?{re.escape(host)}(?::([0-9]+))?/?(?![a-z0-9.:%@/-])"
    matches = re.findall(pattern, text.lower())
    if any(scheme not in {"", "http"} for scheme, _ in matches):
        return "unmatched_or_ambiguous"
    ports = {seen_port for _, seen_port in matches}
    if ports == {str(port)}:
        return "exact"
    if ports == {""}:
        return "host_only"
    return "unmatched_or_ambiguous"

FIXTURE_HOST = r"clipper-qa-[a-f0-9]{32}\.test"

def classify_fixture_warning(text, host, port):
    text = text.lower()
    if re.search(r"\*|\ball (?:web)?sites\b|\bany (?:web)?site\b|\ball hosts\b", text):
        return "unmatched_or_ambiguous"
    names = set(re.findall(r"(?<![\w.@/-])(?:[a-z0-9-]+\.)+[a-z0-9-]+(?![\w-])", text.replace("https://", " ")))
    if names != {host} or re.search(r"(?<!s)http://|[\w.-]+@|(?<![\w.-])localhost(?![\w.-])", text):
        return "unmatched_or_ambiguous"
    ports = set(re.findall(rf"{re.escape(host)}:([0-9]+)", text))
    if ports - {str(port)}:
        return "unmatched_or_ambiguous"
    return "exact"

def has_extension_name(text):
    return re.search(r"(?<![a-z0-9])subkit\s+clipper(?![a-z0-9])", text, flags=re.IGNORECASE) is not None

def native_role_path(roles):
    return not any(role.lower() in WEB_ROLES for role in roles)

def self_test():
    def classify(text):
        return classify_loopback_warning(text, "127.0.0.1", 18085)

    assert classify("Read http://127.0.0.1:18085/") == "exact"
    assert classify("Read https://127.0.0.1:18085") == "unmatched_or_ambiguous"
    assert classify("Read 127.0.0.1:180851") == "unmatched_or_ambiguous"
    assert classify("Read 127.0.0.1:18085 or 127.0.0.1:18086") == "unmatched_or_ambiguous"
    assert classify("Read 127.0.0.1 or 127.0.0.1:18085") == "unmatched_or_ambiguous"
    assert classify("Read and change data on 127.0.0.1") == "host_only"
    assert classify("Read example.test/127.0.0.1:18085") == "unmatched_or_ambiguous"
    assert classify("Read 127.0.0.10") == "unmatched_or_ambiguous"
    host = "clipper-qa-" + "a" * 32 + ".test"
    assert classify_fixture_warning("Read and change data on " + host, host, 18085) == "exact"
    assert classify_fixture_warning("Read data on https://" + host + ":18085", host, 18085) == "exact"
    for warning in (
        "Read *.test", "Read all sites and " + host, "Read " + host + ".example.test",
        "Read " + host + " and other.test", "Read localhost and " + host,
        "Read [*.]" + host, "Read " + host + ":18086", "Read http://" + host,
        "Read https://other.test/" + host, "Read https://" + host + "@other.test",
    ):
        assert classify_fixture_warning(warning, host, 18085) == "unmatched_or_ambiguous", warning
    assert has_extension_name("SubKit Clipper wants access")
    assert not has_extension_name("Other SubKit ClipperX prompt")
    assert native_role_path(["application", "frame", "dialog"])
    assert not native_role_path(["application", "document web", "dialog"])
    print(json.dumps({"status": "passed", "fixtures": ["exact-port", "wrong-port", "mixed-ports", "host-only", "URL-path-decoy", "web-dialog", "isolated-host", "foreign-and-broad-hosts"]}))

if sys.argv[1:] == ["--self-test"]:
    self_test()
    raise SystemExit(0)

if len(sys.argv) not in {4, 5} or (len(sys.argv) == 5 and sys.argv[4] != "--observe-only"):
    raise SystemExit("usage: approve_optional_host_permission.py <origin> <evidence-dir> <attempt> [--observe-only]")
origin, evidence_dir, attempt = sys.argv[1:4]
observe_only = len(sys.argv) == 5
parsed = urlparse(origin)
fixture = re.fullmatch(rf"https://{FIXTURE_HOST}:[0-9]+", origin)
loopback = re.fullmatch(r"http://127\.0\.0\.1:[0-9]+", origin)
if not parsed.port or not (fixture or loopback):
    raise SystemExit("expected a disposable Clipper fixture origin")
classify_warning = classify_fixture_warning if fixture else classify_loopback_warning

result = {
    "attempt": int(attempt),
    "origin": origin,
    "backend": "atspi",
    "status": "not_found",
    "clicked": False,
    "candidateCount": 0,
    "allowButtonCount": 0,
    "screenshot": None,
}

try:
    import pyatspi  # type: ignore
except Exception as error:
    result.update(status="unavailable", reason=type(error).__name__)
    print(json.dumps(result, sort_keys=True))
    raise SystemExit(0)

def text_of(node):
    values = [getattr(node, "name", "") or "", getattr(node, "description", "") or ""]
    return " ".join(values)

def role_of(node):
    try:
        return node.getRoleName().lower()
    except Exception:
        return ""

def children(node):
    try:
        return [node[index] for index in range(node.childCount)]
    except Exception:
        return []

def descendants(root, maximum=700):
    pending = [root]
    result_nodes = []
    while pending and len(result_nodes) < maximum:
        current = pending.pop()
        if role_of(current) in WEB_ROLES:
            continue
        result_nodes.append(current)
        pending.extend(reversed(children(current)))
    return result_nodes

def visible(node):
    try:
        states = node.getState()
        return states.contains(pyatspi.STATE_VISIBLE) and states.contains(pyatspi.STATE_SHOWING)
    except Exception:
        return False

def native_dialogs(app):
    dialogs = []
    pending = [(app, [role_of(app)])]
    while pending:
        node, roles = pending.pop()
        role = role_of(node)
        if role in {"dialog", "alert", "frame", "window"} and native_role_path(roles) and visible(node):
            dialogs.append(node)
        # A browser-page DOM dialog can have the same role/name as a native prompt.
        # Do not descend through web/document accessibility trees at all.
        if role in WEB_ROLES:
            continue
        for child in reversed(children(node)):
            pending.append((child, roles + [role_of(child)]))
    return dialogs

def rect_of(node):
    try:
        component = node.queryComponent()
        rect = component.getExtents(pyatspi.DESKTOP_COORDS)
        if rect.width >= 120 and rect.height >= 80:
            return (rect.x, rect.y, rect.width, rect.height)
    except Exception:
        pass
    return None

def screenshot(rect):
    x, y, width, height = rect
    if x < 0 or y < 0 or width > 2400 or height > 1600:
        return None
    output = Path(evidence_dir) / f"permission-prompt-atspi-{attempt}.png"
    try:
        # Crop only the browser-owned prompt, never the full desktop or Options form.
        subprocess.run(
            ["import", "-window", "root", "-crop", f"{width}x{height}+{x}+{y}", str(output)],
            check=True,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return output.name if output.is_file() and output.stat().st_size > 0 else None

def node_key(node):
    # Nested native alerts can expose the same Allow through distinct wrappers.
    # Identify it by role, name and on-screen extents instead of object identity.
    try:
        rect = node.queryComponent().getExtents(pyatspi.DESKTOP_COORDS)
        extents = (rect.x, rect.y, rect.width, rect.height)
    except Exception:
        extents = ("unavailable", id(node))
    return (role_of(node), (getattr(node, "name", "") or "").strip().lower(), extents)

def press_allow(button):
    try:
        action = button.queryAction()
        for index in range(action.nActions):
            if action.getName(index).lower() in {"click", "press"}:
                return bool(action.doAction(index))
    except Exception:
        return False
    return False

try:
    desktop = pyatspi.Registry.getDesktop(0)
    chrome_apps = [
        app for app in children(desktop)
        if role_of(app) == "application"
        and re.sub(r"[^a-z]", "", getattr(app, "name", "").lower()) in {"chromium", "chromiumbrowser", "googlechrome", "chrome", "chromefortesting", "googlechromefortesting"}
    ]
    result["desktopApplications"] = len(children(desktop))
    result["chromeApplications"] = len(chrome_apps)
    result["nativeWindowRoles"] = []
    result["observeOnly"] = observe_only
    result["promptScopeCounts"] = {"exact": 0, "host_only": 0, "unmatched_or_ambiguous": 0}
    candidates = []
    for app in chrome_apps:
        for dialog in native_dialogs(app):
            result["nativeWindowRoles"].append(role_of(dialog))
            # A window can include the Options page and its credentials. Only
            # crop or interact with an actual native dialog widget.
            if role_of(dialog) not in {"dialog", "alert"}:
                continue
            nodes = descendants(dialog, 240)
            prompt = " ".join(text_of(node) for node in nodes)
            if not has_extension_name(prompt) or "requested additional permissions" not in prompt.lower():
                continue
            scope = classify_warning(prompt, parsed.hostname, parsed.port)
            result["promptScopeCounts"][scope] += 1
            if scope != "exact":
                continue
            allows = [
                node for node in nodes
                if role_of(node) in {"push button", "button"}
                and (getattr(node, "name", "") or "").strip().lower() == "allow"
                and visible(node)
                and node.getState().contains(pyatspi.STATE_ENABLED)
            ]
            # Chromium can expose the same Allow in nested native alerts.
            keys = [node_key(node) for node in allows]
            if not (len(allows) == 1 and any(keys == [node_key(node) for node in previous]
                                             for _, previous in candidates)):
                candidates.append((dialog, allows))
    result["candidateCount"] = len(candidates)
    result["allowButtonCount"] = sum(len(allows) for _, allows in candidates)
    if len(candidates) != 1 or len(candidates[0][1]) != 1:
        result["status"] = (
            "chrome_ax_unavailable" if not chrome_apps else "ambiguous" if candidates
            else "host_only_warning" if result["promptScopeCounts"]["host_only"] else "not_found"
        )
    elif observe_only:
        result["status"] = "exact_prompt_observed"
    else:
        dialog, allows = candidates[0]
        rect = rect_of(dialog)
        result["screenshot"] = screenshot(rect) if rect else None
        if not result["screenshot"]:
            result["status"] = "pre_grant_capture_failed"
            print(json.dumps(result, sort_keys=True))
            raise SystemExit(0)
        result["clicked"] = press_allow(allows[0])
        result["status"] = "clicked" if result["clicked"] else "action_refused"
except Exception as error:
    result.update(status="inspection_failed", reason=type(error).__name__)

print(json.dumps(result, sort_keys=True))
