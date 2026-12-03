#!/usr/bin/env python3
"""Drive native Chromium UI (context menu, permission prompt) through AT-SPI.

Only native widgets are touched; web content subtrees are never entered.

usage:
  native_ui.py menu-item <exact name> [--observe] [--timeout <seconds>]
  native_ui.py permission <origin> <deny|count> [--timeout <seconds>]
  native_ui.py toolbar <extension name> [--timeout <seconds>]   (Extensions menu -> extension)
  native_ui.py --self-test
Prints one JSON object. Exit code 0 means the helper ran, not that it found anything.
"""
import json
import re
import sys
import time
from urllib.parse import urlparse

WEB_ROLES = {"document", "document frame", "document web", "web", "html content"}
BROWSERS = {"chromium", "chromiumbrowser", "googlechrome", "chrome", "chromefortesting",
            "googlechromefortesting"}


def has_extension_name(text):
    return re.search(r"(?<![a-z0-9])subkit\s+clipper(?![a-z0-9])", text, flags=re.IGNORECASE) is not None


def prompt_matches(text, host):
    lowered = text.lower()
    return (has_extension_name(text) and "requested additional permissions" in lowered
            and host.lower() in lowered)


def parse_args(argv):
    timeout = 6.0
    rest = []
    observe = False
    index = 0
    while index < len(argv):
        if argv[index] == "--timeout":
            timeout = float(argv[index + 1])
            index += 2
            continue
        if argv[index] == "--observe":
            observe = True
        else:
            rest.append(argv[index])
        index += 1
    return rest, timeout, observe


def self_test():
    host = "clipper-qa-" + "a" * 32 + ".test"
    assert prompt_matches("SubKit Clipper has requested additional permissions. Read and change data on " + host, host)
    assert not prompt_matches("Other extension has requested additional permissions on " + host, host)
    assert not prompt_matches("SubKit Clipper has requested additional permissions on other.test", host)
    assert parse_args(["menu-item", "Save page to SubKit", "--timeout", "2"]) == (["menu-item", "Save page to SubKit"], 2.0, False)
    assert parse_args(["menu-item", "x", "--observe"])[2] is True
    print(json.dumps({"status": "passed"}))


def main():
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        return
    args, timeout, observe = parse_args(sys.argv[1:])
    result = {"mode": args[0] if args else None, "status": "not_found", "clicked": False}
    try:
        import pyatspi  # type: ignore
    except Exception as error:  # pragma: no cover - host dependent
        result.update(status="unavailable", reason=type(error).__name__)
        print(json.dumps(result))
        return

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

    def visible(node):
        try:
            states = node.getState()
            return states.contains(pyatspi.STATE_VISIBLE) and states.contains(pyatspi.STATE_SHOWING)
        except Exception:
            return False

    def name_of(node):
        return (getattr(node, "name", "") or "").strip()

    def native_nodes(root, limit=4000):
        pending, found = [root], []
        while pending and len(found) < limit:
            node = pending.pop()
            if role_of(node) in WEB_ROLES:
                continue
            found.append(node)
            pending.extend(reversed(children(node)))
        return found

    def chrome_apps():
        desktop = pyatspi.Registry.getDesktop(0)
        return [app for app in children(desktop) if role_of(app) == "application"
                and re.sub(r"[^a-z]", "", name_of(app).lower()) in BROWSERS]

    def press(node):
        try:
            action = node.queryAction()
            for index in range(action.nActions):
                if action.getName(index).lower() in {"click", "press", "activate"}:
                    return bool(action.doAction(index))
        except Exception:
            return False
        return False

    def click_center(node):
        # Fallback when the accessibility action is refused: a real pointer click
        # at the native widget's on-screen centre (single Xvfb screen).
        try:
            import subprocess
            rect = node.queryComponent().getExtents(pyatspi.DESKTOP_COORDS)
            if rect.width <= 0 or rect.height <= 0:
                return False
            x, y = rect.x + rect.width // 2, rect.y + rect.height // 2
            subprocess.run(["xdotool", "mousemove", str(x), str(y), "click", "1"], check=True, timeout=3,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True
        except Exception:
            return False

    def activate(node):
        if press(node):
            return "action"
        return "pointer" if click_center(node) else None

    def find_prompts(host):
        dialogs = []
        for app in chrome_apps():
            for node in native_nodes(app):
                if role_of(node) in {"dialog", "alert"} and visible(node):
                    text = " ".join(name_of(n) + " " + (getattr(n, "description", "") or "")
                                    for n in native_nodes(node, 240))
                    if prompt_matches(text, host):
                        dialogs.append(node)
        return dialogs

    deadline = time.monotonic() + timeout
    mode = args[0] if args else ""
    try:
        if mode == "menu-item":
            wanted = args[1]
            while True:
                items = []
                for app in chrome_apps():
                    for node in native_nodes(app):
                        if role_of(node) in {"menu item", "check menu item", "radio menu item"} and visible(node):
                            items.append(node)
                result["visibleMenuItems"] = [name_of(node) for node in items][:40]
                matches = [node for node in items if name_of(node) == wanted]
                if matches or time.monotonic() >= deadline:
                    break
                time.sleep(0.25)
            result["matches"] = len(matches)
            if len(matches) == 1:
                result["status"] = "found"
                if not observe:
                    result["via"] = activate(matches[0])
                    result["clicked"] = result["via"] is not None
                    result["status"] = "clicked" if result["clicked"] else "action_refused"
            elif len(matches) > 1:
                result["status"] = "ambiguous"
        elif mode == "permission":
            host = urlparse(args[1]).hostname or ""
            action = args[2]
            while True:
                dialogs = find_prompts(host)
                if dialogs or time.monotonic() >= deadline:
                    break
                time.sleep(0.25)
            result["promptCount"] = len(dialogs)
            if action == "count":
                result["status"] = "counted"
            elif dialogs:
                buttons = [node for node in native_nodes(dialogs[0], 240)
                           if role_of(node) in {"push button", "button"} and visible(node)
                           and name_of(node).lower() in {"deny", "cancel"}]
                result["buttons"] = [name_of(node) for node in buttons]
                if len(buttons) >= 1:
                    result["via"] = []
                    for method in (press, click_center):
                        if method(buttons[0]):
                            result["via"].append(method.__name__)
                        time.sleep(1.0)
                        dialogs = find_prompts(host)
                        if not dialogs:
                            break
                        buttons = [node for node in native_nodes(dialogs[0], 240)
                                   if role_of(node) in {"push button", "button"} and visible(node)
                                   and name_of(node).lower() in {"deny", "cancel"}] or buttons
                    result["promptsLeft"] = len(dialogs)
                    result["clicked"] = not dialogs
                    result["status"] = "clicked" if result["clicked"] else "prompt_still_open"
                else:
                    result["status"] = "button_not_found"
        elif mode == "toolbar":
            wanted = args[1]
            def visible_named(names, roles):
                found = []
                for app in chrome_apps():
                    for node in native_nodes(app):
                        if role_of(node) in roles and visible(node) and name_of(node) in names:
                            found.append(node)
                return found
            buttons = []
            while not buttons and time.monotonic() < deadline:
                buttons = visible_named({"Extensions"}, {"push button", "toggle button", "button"})
                if not buttons:
                    time.sleep(0.25)
            result["extensionsButtons"] = len(buttons)
            if buttons:
                result["menuVia"] = activate(buttons[0])
                entries = []
                while not entries and time.monotonic() < deadline + 3:
                    entries = visible_named({wanted}, {"push button", "button", "menu item"})
                    if not entries:
                        time.sleep(0.25)
                result["entries"] = len(entries)
                if entries:
                    result["via"] = activate(entries[0])
                    result["clicked"] = result["via"] is not None
                    result["status"] = "clicked" if result["clicked"] else "action_refused"
                else:
                    result["status"] = "extension_entry_not_found"
            else:
                result["status"] = "extensions_button_not_found"
        else:
            result["status"] = "usage"
    except Exception as error:
        result.update(status="inspection_failed", reason=type(error).__name__)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
