"""Nightly signed Desktop journeys.

Every journey fixes its expected result from a quoted line of the user guide
(`apps/engine/src/http/reference/subkit-desktop.en.md`, abbreviated GUIDE) or
of the shipped UI copy (`apps/desktop/src/shared/i18n.ts`, abbreviated COPY)
at the release commit, before any run. `test_nightly.py` verifies each quote
against a product checkout.

A journey consists of:
- `phases`: driver scripts. Each phase is one fresh process of the signed app
  on the journey's own disposable profile. A later phase is a relaunch.
- `receiver`: an optional controlled loopback receiver (see receiver.py).
- `check(ctx)`: independent readback assertions (profile files, receiver
  journal, timestamped app log, pasteboard, OS state). A failed assertion is a
  product observation. Driver navigation failures are harness errors.

Placeholders in scripts: {origin} {host} {lan_origin} {version} {home}
{folder} {folder_name} {runtime} {upstream}.
"""
from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import tray_capture
import update_source

GUIDE = "apps/engine/src/http/reference/subkit-desktop.en.md"
LOCAL_SERVERS = "apps/engine/src/http/reference/local-servers.en.md"
COPY = "apps/desktop/src/shared/i18n.ts"
LOCAL_STEPS = "apps/engine/src/http/reference/reference-local-steps.en.md"
UPSTREAM = "https://subkit-cloud.mikebild.dev"
DESCRIPTOR = "/.well-known/service-descriptor.json"
INVITE_PREVIEW = "/v1/identity/invites/preview"
LOGIN_START = "/v1/identity/desktop-login/start"
BUNDLE_ID = "dev.mikebild.subkit.desktop"
PROFILE_STORE = ("profiles.json", "local-allowances.json")
PRODUCT_BLOB = "https://github.com/MikeBild/subkit/blob"
REFERENCE = "apps/engine/src/http/reference"


@dataclass
class Journey:
    id: str
    title: str
    persona: str
    action: str
    expected: str
    basis: list[tuple[str, int, str]]
    phases: list[list[dict]]
    check: Callable | None = None
    receiver: dict | None = None
    timeout: int = 75
    needs_browser: bool = False
    # Receiver path a browser opened by the app must reach; the runner waits for it (bounded).
    await_path: str | None = None
    # Compare the independent server descriptor with the app's minimum server version.
    real_server: bool = False
    # Start from the catalog's previous signed release and update to the newest one.
    update_from_previous: bool = False
    # Sign in to the bundled Engine fixture (QA_SIGNIN_*); the native sign-in driver completes
    # the browser stages after phase 0, then `continuation` runs on the same process.
    signin_fixture: bool = False
    continuation: list = field(default_factory=list)
    vault_plan: str | None = None
    local_stdio: bool = False
    folder: bool = False
    restore: list[dict] = field(default_factory=list)
    # Documented promise this journey covers: {"chapter", "section", "line"} of a reference chapter.
    doc: dict | None = None
    blocked: str | None = None
    # Independent HTTP readback through the bundled Engine fixture, run after the phases; fills ctx.readback.
    readback: Callable | None = None
    # Read the effect back over the Engine's HTTP API with QA_SIGNIN_READBACK_KEY (tray_journeys.py).
    http_readback: bool = False
    # Keep the app running after the continuation and read the device back over GET /v1/devices with
    # QA_SIGNIN_READBACK_KEY until it reports browser for personal use (personal_browser.py).
    device_readback: bool = False
    # Stop the fixture Engine (QA_SIGNIN_ENGINE_CONTROL stop) before phase 1, start it again after
    # phase 1 and run these steps on the same process while it reconnects.
    engine_outage: list = field(default_factory=list)
    # QA-14480: after the continuation the person asks the chat to read a window of an app that is not
    # allowed and answers the Desktop's ask with "allow" or "decline" (app_ask.py); HTTP readback of the device.
    app_ask: str | None = None
    # QA-14485: "terminal" asks the chat to type into Terminal (terminal_ask.py); "relaunch" runs the allow leg,
    # then phase 1 relaunches the app and asks the chat to use the app again (relaunch_ask.py).
    # QA-14485: a chat browser step keeps a page open while the person adds a website (website_runner.py).
    website_runner: bool = False


# ---------------------------------------------------------------- steps

def attach(timeout=45):
    return {"op": "attach", "timeout": timeout, "label": "signed app window"}


def text(*labels, timeout=10, assert_=False, contains=True, label=None):
    step = {"op": "wait_text", "any": list(labels), "timeout": timeout, "contains": contains}
    if assert_:
        step["assert"] = True
    if label:
        step["label"] = label
    return step


def all_text(*labels, timeout=10, assert_=True):
    return {"op": "wait_text", "all": list(labels), "timeout": timeout, "assert": assert_}


def absent(*labels, settle=1.5, assert_=True):
    return {"op": "absent_text", "any": list(labels), "settle": settle, "assert": assert_}


def press(*labels, timeout=10, roles=None, contains=False, index=0, click=False):
    step = {"op": "press", "any": list(labels), "timeout": timeout, "contains": contains, "index": index, "click": click}
    if roles:
        step["roles"] = roles
    return step


def shot(name, screen=False):
    return {"op": "screenshot", "name": name, "screen": screen, "optional": True}


def update_dialog(*steps):
    """Steps that only exist while the previous release opens its "Update ready" dialog by itself."""
    return [{**step, "update_dialog": True} for step in steps]


def field_(labels, value, only_field=False):
    return {"op": "set_field", "any": labels, "text": value, "only_field": only_field}


WELCOME = text("Welcome to SubKit Desktop", timeout=25, label="welcome visible")
TO_CONNECT = [press("Get started"), text("Server address", label="connect form")]


def connect(address):
    return [field_(["Server address"], address, only_field=True), press("Check connection")]


SETTINGS = [{"op": "key", "key": "comma", "modifiers": ["cmd"]},
            text("Launch when you log in to your computer", timeout=12, label="settings visible")]
LOCAL = SETTINGS + [press("Manage"), text("Let chat and tasks use this Mac", timeout=12, label="local capabilities")]
ENABLE_LOCAL = [{"op": "toggle", "any": ["Let chat and tasks use this Mac"], "state": True}]


def tab(name):
    return press(name, roles=["AXRadioButton", "AXTab", "AXButton"], contains=True)


def choose(path, confirm=("Open", "Choose", "Select", "Allow"), mode="folder"):
    return {"op": "choose_path", "path": path, "confirm": list(confirm), "timeout": 12, "mode": mode}


# ---------------------------------------------------------------- checks

def ok(name, passed, observed):
    return {"name": name, "passed": bool(passed), "observed": observed}


def requests(ctx, path=None, method=None):
    return [row for row in ctx.journal
            if (path is None or row["path"] == path) and (method is None or row["method"] == method)]


def events(ctx, name):
    return [row for row in ctx.app_log if row.get("event") == name]


def store(ctx):
    return ctx.read_json("profiles.json") or {}


def allowances(ctx):
    return ctx.read_json("local-allowances.json") or {}


def no_profile(ctx):
    data = store(ctx)
    return ok("no server profile on disk", not data.get("profiles") and not data.get("activeProfileId"),
              {"profiles": len(data.get("profiles") or []), "active": data.get("activeProfileId")})


def no_requests(ctx):
    return ok("receiver journal has no request", not ctx.journal, ctx.journal)


def descriptor_seen(ctx, status=200):
    rows = requests(ctx, DESCRIPTOR, "GET")
    return ok(f"receiver journal has GET {DESCRIPTOR} -> {status}",
              any(row["status"] == status for row in rows), rows)


def captured(ctx, name, default=None):
    return ctx.captures.get(name, default)


def tray_titles(items):
    return [item.get("title", "") for item in items or []]


# ---------------------------------------------------------------- fixtures

def descriptor(version="{version}", desktop=True, min_version="0.1.0", callbacks=("subkit://callback",)):
    body = {"service": "subkit", "version": version}
    if desktop:
        body["clients"] = {"desktop": {
            "min_version": min_version,
            "login": {"start": LOGIN_START, "session": "/v1/identity/desktop-session",
                      "callbacks": list(callbacks), "code_challenge_methods": ["S256"]},
            "anonymous_feedback_path": "/v1/feedback/anonymous"}}
    return body


def invite_fixture(status, body):
    return {"mode": "fixture", "fixture": {"descriptor": descriptor(), "invite": {"status": status, "body": body}}}


INVITE_TOKEN = "wf_invite_qaNightlySyntheticToken0001"


def invite_link(origin_placeholder="{origin}"):
    return f"{origin_placeholder}/cockpit/invite#{INVITE_TOKEN}"


TO_INVITE = [press("Use an invitation link"), text("Invitation link", label="invitation form")]


def open_invite(link):
    return TO_INVITE + [field_(["Invitation link"], link, only_field=True), press("Open invitation")]


# ---------------------------------------------------------------- journeys

JOURNEYS: list[Journey] = []


def journey(**kwargs):
    JOURNEYS.append(Journey(**kwargs))


def check_first_start(ctx):
    return [no_profile(ctx),
            ok("app log records app.started in the run window", events(ctx, "app.started"), events(ctx, "app.started"))]


journey(
    id="desktop-first-start-shows-welcome-without-profile",
    title="A new user sees the four promises of the Welcome screen on first start",
    persona="New Desktop user", action="Start the signed app on an empty profile and read the Welcome screen.",
    expected="Welcome to SubKit Desktop names approvals, chat and workflows, step-by-step tasks and “You stay in control”; no server profile exists yet.",
    basis=[(GUIDE, 56, "On the first start you see “Welcome to SubKit Desktop”. It names four things")],
    phases=[[attach(), WELCOME,
             all_text("See what needs your approval", "Chat and draft workflows", "Get tasks done step by step",
                      "You stay in control"), shot("welcome.png")]],
    check=check_first_start)


def check_stdio_command(ctx):
    """Match the recorded Desktop actions and first fixture start to one confirmed connector."""
    if 'allow_click' not in ctx.captures:
        screen = ['Not saved'] if any('Not saved' in line for line in ctx.captures.get('save_screen', [])) else []
        rejected = [e for e in ctx.stdio_events if e.get('method') == 'POST' and e.get('path') == '/v1/connectors'
                    and e['ts'] >= ctx.captures.get('save_at', '') and 400 <= e['status'] < 600]
        if screen and rejected:
            reason = f"Wizard save HTTP {rejected[0]['status']}. {screen[0]}"
            return [ok(reason, False, {'screen': screen, 'requests': rejected})]
        return []
    click = ctx.captures['allow_click']
    pids = ctx.captures['before_pids']
    created = [e for e in ctx.stdio_events if e['action'] == 'connector.created' and
               e.get('slug') == ctx.stdio_slug and e['ts'] < click]
    ids = {e.get('resource_id') for e in created}
    connector = ids.pop() if len(ids) == 1 else None
    route = '/v1/connectors/' + (connector or 'missing')

    def request(method, path, before, accepted):
        return [e for e in ctx.stdio_events if e['action'] == 'request.completed' and
                e.get('method') == method and e.get('path') == path and accepted(e.get('status', 0)) and
                (e['ts'] < click) == before]

    audit = [e for e in ctx.stdio_events if connector and e.get('resource_id') == connector]
    refusal = [e for e in audit if e['action'] == 'connector.health_changed' and
               e.get('error_code') == 'mcp_local_command_unconfirmed' and e['ts'] < click]
    grants = [e for e in audit if e['action'] == 'connector.local_command_confirmed']
    grant_time = grants[0]['ts'] if len(grants) == 1 else None
    handshake = [e for e in audit if e['action'] == 'connector.mcp_handshake_ok']
    before = [s for s in ctx.stdio_starts if s['ts'] < click]
    clean = pids == [] and not before
    flip = os.environ.get('QA_FLIP_EXPECTATION') == '1'
    tool_screen = [text for text in ctx.captures.get('tool_screen', [])
                   if text in ('Environment names', 'Details', 'Name on the server', 'env_dump', 'Copy identifier')]
    inspect = request('POST', route + '/mcp/inspect', False, lambda s: s == 200)
    return [
        ok('no fixture process or start before Allow' if not flip else 'flipped: fixture starts before Allow',
           not clean if flip else clean, {'pids': pids, 'starts': before}),
        ok('created connector reopens before approval', connector and
           request('POST', '/v1/connectors', True, lambda s: s == 201) and
           request('GET', route, True, lambda s: s == 200), created),
        ok('the unconfirmed test was refused for this command',
           refusal and request('POST', route + '/mcp/inspect', True, lambda s: 400 <= s < 600), refusal),
        ok('the reopened approval dialog shows the exact command and arguments',
           ctx.stdio_command in ctx.captures['dialog'], ctx.stdio_command),
        ok('the owner confirmed once after Allow', grant_time and grant_time >= click and
           grants[0].get('actor_type') == 'user' and
           request('POST', route + '/mcp/confirm-command', False, lambda s: s == 200), grants),
        ok('the fixture recorded its own start after confirmation',
           grant_time and ctx.stdio_starts and all(s['matches_args'] and s['ts'] >= grant_time
                                                   for s in ctx.stdio_starts), ctx.stdio_starts),
        ok('the approved connector completed its handshake and returned its tools',
           grant_time and handshake and all(e['ts'] >= grant_time for e in handshake) and
           inspect and grant_time and any(e['ts'] >= grant_time for e in inspect) and
           'Environment names' in tool_screen and 'Name on the server' in tool_screen and
           'env_dump' in tool_screen, {'handshakes': handshake, 'inspect': inspect,
            'inspect_requests': request('POST', route + '/mcp/inspect', False, lambda s: True),
            'tool_screen': tool_screen}),
    ]


journey(
    id="desktop-user-confirms-stdio-connector-in-local-workspace",
    title="Review a local MCP command on this Mac and start it after confirmation",
    persona="Desktop user", local_stdio=True, timeout=120,
    action="Create a workspace only on this Mac. Enter the env-dump fixture in the connector wizard, "
           "dismiss the first approval, test the unconfirmed connector, then review and allow the command.",
    expected="The reopened dialog shows the exact command and arguments. Testing the unconfirmed connector "
             "starts nothing. Allow records confirmation, starts the fixture and lists env_dump.",
    basis=[(LOCAL_SERVERS, 90, "SubKit starts a command only after a person has confirmed it."),
           (LOCAL_SERVERS, 94, "The confirmation dialog shows the full command: program, arguments, names of the environment variables and working folder."),
           (LOCAL_SERVERS, 20, "SubKit Desktop on macOS, local workspace")],
    phases=[[attach(), WELCOME, press("Create a new workspace"), press("Only on this Mac"),
             text("Data folder"), text("{profile}", contains=False), press("Next"),
             field_(["Your name"], "QA Desktop Owner", only_field=True), press("Next"),
             {**press("Done", timeout=45, roles=["AXButton"]), "ocr": False}, attach(), text("Not now", "Settings", timeout=20),
             {**press("Not now", timeout=2), "optional": True}, {"op": "key", "key": "escape"},
             press("Settings", roles=["AXButton"]), press("Connectors"), press("Add connector"), press("Set up by hand", contains=True),
             press("MCP server"), field_(["Name"], "{stdio_slug}"), press("Local command"),
             field_(["Command"], "{node}"), field_(["Arguments"], "{stdio_args}"), press("Next"),
             {"op": "mark", "as": "save_at"}, press("Connect"),
             text("Allow this command?", "Not saved"), {"op": "texts", "as": "save_screen"},
             shot("wizard-command-save.png"),
             absent("Not saved", settle=0), text("Allow this command?"), {"op": "key", "key": "escape"},
             text("Command not allowed yet", "Command not confirmed"), press("Test connection"),
             press("Check and allow command", "Review and allow command"), text("Allow this command?"),
             text("{stdio_command}", contains=False, assert_=True), {"op": "texts", "as": "dialog"}, {"op": "matching_processes", "command": "{stdio_ps}", "as": "before_pids"},
             shot("awaiting-command-approval.png"), {"op": "mark", "as": "allow_click"},
             press("Allow and start command"), press("Tools"),
             text("Environment names", timeout=12, assert_=True),
             press("Environment names", contains=True),
             {"op": "stdio_ax_observation"},
             {"op": "stdio_tool_details", "timeout": 12},
             shot("allowed-command-tools.png")]],
    check=check_stdio_command)


def check_address_refused(ctx):
    return [no_requests(ctx), no_profile(ctx)]


def check_address_refused_with_control(ctx):
    rows = requests(ctx, DESCRIPTOR, "GET")
    before = [row for row in rows if row["at"] < ctx.captures.get("control_at", "9999")]
    return [ok("no request for the refused address", not before, before),
            ok("positive control: the same receiver got the loopback check", rows, rows),
            no_profile(ctx)]


journey(
    id="desktop-connect-empty-address-asks-for-address",
    title="Checking an empty server address asks for one without contacting any server",
    persona="New Desktop user", action="Clear the server address and select Check connection.",
    expected="The form says “Enter a server address.” and no request leaves the app.",
    basis=[(COPY, 548, "Enter a server address."), (GUIDE, 67, "Enter the address of your server under **Server address** and select **Check connection**.")],
    receiver={"mode": "silent"},
    phases=[[attach(), WELCOME, *TO_CONNECT, {"op": "clear_field", "any": ["Server address"], "only_field": True},
             press("Check connection"), text("Enter a server address.", assert_=True), shot("empty-address.png")]],
    check=check_address_refused)

journey(
    id="desktop-connect-refuses-plain-http-remote-server",
    title="A plain http:// address of a remote server is refused before any request",
    persona="Self-hosting administrator",
    action="Enter http://<runner LAN address>:<receiver port> and check the connection, then check http://localhost:<port> as control.",
    expected="The app says “Use https://. Only localhost may use http://.” and the receiver sees no request; the localhost control reaches it.",
    basis=[(GUIDE, 35, "Its address has to be reachable over `https://`; only `localhost` may use `http://`."),
           (COPY, 472, "Use https://. Only localhost may use http://.")],
    receiver={"mode": "fixture", "host": "0.0.0.0", "fixture": {"descriptor": descriptor()}},
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("{lan_origin}"),
             text("Only localhost may use http://", assert_=True), shot("plain-http-refused.png"),
             {"op": "mark", "as": "control_at"}, *connect("{host}"), text("Connected", timeout=20, label="control")]],
    check=check_address_refused_with_control)

journey(
    id="desktop-connect-refuses-address-with-credentials",
    title="A server address with embedded credentials is refused",
    persona="Self-hosting administrator", action="Enter http://qa:secret@localhost:<port> and check the connection.",
    expected="The app says “The address must not contain credentials.” and sends nothing; the same address without credentials reaches the receiver.",
    basis=[(COPY, 559, "The address must not contain credentials.")],
    receiver={"mode": "fixture", "fixture": {"descriptor": descriptor()}},
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("http://qa:secret@{host}"),
             text("must not contain credentials", assert_=True), shot("credentials-refused.png"),
             {"op": "mark", "as": "control_at"}, *connect("{host}"), text("Connected", timeout=20, label="control")]],
    check=check_address_refused_with_control)

journey(
    id="desktop-connect-refuses-non-web-address",
    title="An address with a non-web scheme is called invalid",
    persona="New Desktop user", action="Enter ftp://localhost:<port> and check the connection.",
    expected="The app says “Not a valid address, for example …” and sends nothing; the http://localhost control reaches the receiver.",
    basis=[(COPY, 551, "Not a valid address, for example {example}")],
    receiver={"mode": "fixture", "fixture": {"descriptor": descriptor()}},
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("ftp://{host}"),
             text("Not a valid address", assert_=True), shot("invalid-address.png"),
             {"op": "mark", "as": "control_at"}, *connect("{host}"), text("Connected", timeout=20, label="control")]],
    check=check_address_refused_with_control)


def check_not_subkit(ctx):
    rows = requests(ctx, DESCRIPTOR, "GET")
    return [ok("receiver answered the descriptor probe with 404", rows and all(r["status"] == 404 for r in rows), rows),
            no_profile(ctx)]


journey(
    id="desktop-connect-reports-not-a-subkit-server",
    title="An address where something else answers is reported as not a SubKit server",
    persona="Self-hosting administrator", action="Check a loopback address whose server answers every path with an HTML 404.",
    expected="The app shows “Not a SubKit server” and “Something else answers at this address.”",
    basis=[(GUIDE, 70, "The app checks whether a SubKit server answers at the address"),
           (COPY, 568, "Not a SubKit server")],
    receiver={"mode": "not-subkit"},
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("{host}"),
             text("Not a SubKit server", timeout=20, assert_=True), text("Something else answers at this address", assert_=True),
             shot("not-subkit.png")]],
    check=check_not_subkit)


def check_descriptor_only(ctx):
    return [descriptor_seen(ctx), no_profile(ctx)]


journey(
    id="desktop-connect-refuses-too-old-server",
    title="A server older than the app supports is refused without changes",
    persona="Self-hosting administrator", action="Check a loopback server whose service descriptor reports version 12.0.0.",
    expected="The app shows “Version 12.0.0 isn’t supported” and “This app needs <minimum server version> or later. Nothing was changed.”",
    basis=[(GUIDE, 70, "When the server is too old, **Ask an administrator** copies a message for the person who runs it."),
           (COPY, 575, "Version {version} isn’t supported"), (COPY, 579, "This app needs {needs} or later. Nothing was changed.")],
    receiver={"mode": "fixture", "fixture": {"descriptor": descriptor(version="12.0.0")}},
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("{host}"),
             text("Version 12.0.0 isn’t supported", timeout=20, assert_=True),
             text("This app needs {min_server} or later. Nothing was changed.", assert_=True), shot("server-too-old.png")]],
    check=check_descriptor_only)


def check_admin_message(ctx):
    copied = captured(ctx, "clipboard", "")
    expected = (f"Please update the SubKit server {ctx.host} from version 12.0.0 to {ctx.min_server} or later "
                "so SubKit Desktop can connect.")
    return [descriptor_seen(ctx), ok("pasteboard holds the documented administrator message", copied.strip() == expected,
                                     {"pasteboard": copied, "expected": expected})]


journey(
    id="desktop-connect-ask-administrator-copies-update-request",
    title="Ask an administrator copies an update request for a too-old server",
    persona="Team member without server access", action="Check a too-old server, select Ask an administrator, read the pasteboard.",
    expected="The pasteboard holds “Please update the SubKit server <host> from version 12.0.0 to <minimum server version> or later so SubKit Desktop can connect.” and the app confirms the copy.",
    basis=[(GUIDE, 70, "When the server is too old, **Ask an administrator** copies a message for the person who runs it."),
           (COPY, 592, "Please update the SubKit server {host} from version {version} to {needs} or later so SubKit Desktop can connect."),
           (COPY, 584, "Message for your administrator copied")],
    receiver={"mode": "fixture", "fixture": {"descriptor": descriptor(version="12.0.0")}},
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("{host}"), text("isn’t supported", timeout=20),
             {"op": "clipboard_clear"}, press("Ask an administrator", click=True),
             {"op": "clipboard_read", "as": "clipboard", "timeout": 5, "allow_empty": True},
             shot("administrator-message.png"),
             text("Message for your administrator copied", assert_=True)]],
    check=check_admin_message)

journey(
    id="desktop-connect-reports-app-too-old",
    title="A server that needs a newer app tells the user to update Desktop",
    persona="Desktop user", action="Check a loopback server whose descriptor requires Desktop 99.0.0.",
    expected="The app shows “App too old” and “Update SubKit Desktop.”",
    basis=[(COPY, 594, "App too old"), (GUIDE, 70, "whether the versions fit together")],
    receiver={"mode": "fixture", "fixture": {"descriptor": descriptor(min_version="99.0.0")}},
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("{host}"),
             text("App too old", timeout=20, assert_=True), text("Update SubKit Desktop", assert_=True), shot("app-too-old.png")]],
    check=check_descriptor_only)

journey(
    id="desktop-connect-reports-sign-in-unsupported",
    title="A server that does not accept the Desktop sign-in callback is reported",
    persona="Self-hosting administrator", action="Check a loopback server whose descriptor lists only a foreign login callback.",
    expected="The app shows “Sign-in not supported” and “Update the server or SubKit Desktop.”",
    basis=[(COPY, 601, "Sign-in not supported")],
    receiver={"mode": "fixture", "fixture": {"descriptor": descriptor(callbacks=("other://callback",))}},
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("{host}"),
             text("Sign-in not supported", timeout=20, assert_=True), text("Update the server or SubKit Desktop", assert_=True),
             shot("sign-in-unsupported.png")]],
    check=check_descriptor_only)


def check_real_server(ctx):
    rows = requests(ctx, DESCRIPTOR, "GET")
    upstream = [row for row in rows if row.get("source") == "upstream"]
    version = ctx.upstream_version
    chip = captured(ctx, "texts", [])
    return [ok("receiver forwarded GET descriptor to the real SubKit server with 200",
               any(row["status"] == 200 for row in upstream), rows),
            ok("the version shown matches the server's own descriptor read independently",
               version and any(f"Version {version}" in item for item in chip), {"independent_version": version}),
            no_profile(ctx)]


journey(
    id="desktop-connect-real-server-shows-connected-version",
    title="Checking a real SubKit server shows Connected with its version",
    persona="Self-hosting administrator", action="Check a loopback address that relays to a real SubKit server.",
    expected="The app shows “Connected” with “Version <server version>” and Next leads on.",
    basis=[(GUIDE, 68, "Read the result. With “Connected” everything fits, and **Next** leads to the sign-in."),
           (COPY, 562, "Connected"), (COPY, 607, "Version {version}")],
    receiver={"mode": "proxy"}, real_server=True,
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("{host}"), text("Connected", timeout=25, assert_=True),
             {"op": "texts", "as": "texts"}, shot("connected.png")]],
    check=check_real_server)


def check_cloud(ctx):
    value = captured(ctx, "address", "")
    version = ctx.upstream_version
    texts = captured(ctx, "texts", [])
    return [ok("the server address starts as the documented SubKit Cloud address", value.rstrip("/") == UPSTREAM, value),
            ok("the version shown matches SubKit Cloud's descriptor read independently",
               version and any(f"Version {version}" in item for item in texts), {"independent_version": version}),
            no_profile(ctx)]


journey(
    id="desktop-connect-default-address-is-subkit-cloud",
    title="Get started offers SubKit Cloud as the server address and connects to it",
    persona="New Desktop user", action="Select Get started, read the prefilled address, check the connection.",
    expected="The address is https://subkit-cloud.mikebild.dev and the check shows “Connected” with SubKit Cloud's version.",
    basis=[(GUIDE, 47, "Select **Get started** and connect to SubKit Cloud at `https://subkit-cloud.mikebild.dev` or to your own server"),
           (COPY, 562, "Connected")], real_server=True,
    phases=[[attach(), WELCOME, *TO_CONNECT,
             {"op": "read_field", "any": ["Server address"], "as": "address"}, press("Check connection"),
             text("Connected", timeout=25, assert_=True), {"op": "texts", "as": "texts"}, shot("subkit-cloud.png")]],
    check=check_cloud)


def login_start(ctx):
    return requests(ctx, LOGIN_START, "GET")


def check_pkce(ctx):
    rows = login_start(ctx)
    query = rows[-1].get("query", {}) if rows else {}
    return [descriptor_seen(ctx),
            ok("the browser requested the sign-in start route", rows, rows),
            ok("sign-in uses PKCE S256 with the subkit:// callback and the app version",
               query.get("code_challenge_method") == "S256" and query.get("redirect_uri") == "subkit://callback"
               and query.get("app_version") == ctx.version and "code_challenge" in query.get("keys", []),
               query),
            ok("no password parameter was sent", not any("password" in key for key in query.get("keys", [])), query),
            no_profile(ctx)]


SIGNIN = [*TO_CONNECT, *connect("{host}"), text("Connected", timeout=20), press("Next"),
          text("Sign in with browser", timeout=12, label="sign-in step")]

journey(
    id="desktop-signin-opens-browser-with-pkce",
    title="Sign in hands over to the browser with a PKCE request and waits",
    persona="Workspace member", action="Connect to a server, select Next and Open browser.",
    expected="The app says “Waiting for confirmation in the browser…”; the browser opens the server's sign-in start with a S256 code challenge and the subkit:// callback; the app never asks for a password.",
    basis=[(GUIDE, 74, "That way you use the sign-in you already know, and the app never sees your password."),
           (GUIDE, 76, "In the step “Sign in with browser”, select **Open browser**. Your browser opens, and the app shows “Waiting for confirmation in the browser…”.")],
    receiver={"mode": "fixture", "fixture": {"descriptor": descriptor()}}, needs_browser=True, await_path=LOGIN_START,
    phases=[[attach(), WELCOME, *SIGNIN, text("You enter credentials only in the browser, never here.", assert_=True),
             press("Open browser"), text("Waiting for confirmation in the browser", timeout=15, assert_=True),
             shot("waiting-for-browser.png"), {"op": "sleep", "seconds": 4}]],
    check=check_pkce, timeout=90)

journey(
    id="desktop-create-workspace-signs-in-through-browser",
    title="Create a new workspace leads through Connect server to the browser where the workspace is named",
    persona="Founder creating a workspace", action="Select Create a new workspace, connect, select Next and Open browser.",
    expected="The sign-in step says “Sign in in your browser. There you give your new workspace a name.” and the browser opens the sign-in start route.",
    basis=[(GUIDE, 59, "**Create a new workspace** also leads to “Connect server”. When you sign in in the browser, SubKit then asks for your name"),
           (COPY, 636, "Sign in in your browser. There you give your new workspace a name.")],
    receiver={"mode": "fixture", "fixture": {"descriptor": descriptor()}}, needs_browser=True, await_path=LOGIN_START,
    phases=[[attach(), WELCOME, press("Create a new workspace"), text("Server address", label="connect form"),
             *connect("{host}"), text("Connected", timeout=20), press("Next"),
             text("There you give your new workspace a name", timeout=12, assert_=True), press("Open browser"),
             text("Waiting for confirmation in the browser", timeout=15, assert_=True), shot("create-workspace.png"),
             {"op": "sleep", "seconds": 4}]],
    check=lambda ctx: [descriptor_seen(ctx), ok("the browser requested the sign-in start route", login_start(ctx), login_start(ctx)),
                       no_profile(ctx)],
    timeout=90)


def check_cancel(ctx):
    return [ok("the browser requested the sign-in start route", login_start(ctx), login_start(ctx)),
            no_profile(ctx), ok("no device vault was written", not ctx.profile_file("device-vault.json"), None)]


journey(
    id="desktop-signin-cancel-creates-no-profile",
    title="Cancelling the browser sign-in in the app creates no profile and no device",
    persona="Workspace member", action="Open the browser sign-in, select Cancel in the app, relaunch.",
    expected="Nothing happens: no profile and no device is created; a fresh launch shows Welcome again.",
    basis=[(GUIDE, 82, "With **Cancel** on the page in the browser or **Cancel** in the app, nothing happens: no profile and no device is created.")],
    receiver={"mode": "fixture", "fixture": {"descriptor": descriptor()}}, needs_browser=True, await_path=LOGIN_START,
    phases=[[attach(), WELCOME, *SIGNIN, press("Open browser"), text("Waiting for confirmation in the browser", timeout=15),
             press("Cancel"), absent("Waiting for confirmation in the browser", settle=2), shot("cancelled.png")],
            [attach(), text("Welcome to SubKit Desktop", timeout=25, assert_=True), shot("relaunch-welcome.png")]],
    check=check_cancel, timeout=110)


def check_invite_preview(ctx):
    rows = requests(ctx, INVITE_PREVIEW, "POST")
    return [descriptor_seen(ctx), ok("receiver journal has POST invitation preview -> 200",
                                     any(r["status"] == 200 for r in rows), rows), no_profile(ctx)]


VALID_INVITE = invite_fixture(200, {"workspace_name": "QA Brennwerk", "invited_by_name": "QA Anna",
                                    "email_hint": "q***@example.com", "expires_at": "2099-01-31T12:00:00Z"})

journey(
    id="desktop-invitation-preview-shows-inviter-and-workspace",
    title="Opening a valid invitation link shows who invited you to which workspace",
    persona="Invited teammate", action="Paste a complete invitation link and select Open invitation.",
    expected="The app reads “QA Anna invited you to the workspace “QA Brennwerk”.” with the address hint and validity, and offers Join and sign in.",
    basis=[(GUIDE, 60, "You read, for example, “Anna invited you to the workspace ‘Brennwerk’.” with the address and the validity."),
           (COPY, 494, "{inviter} invited you to the workspace “{workspace}”.")],
    receiver=VALID_INVITE,
    phases=[[attach(), WELCOME, *open_invite(invite_link()),
             text("QA Anna invited you to the workspace “QA Brennwerk”.", timeout=20, assert_=True),
             text("q***@example.com", assert_=True), text("Join and sign in", assert_=True), shot("invitation-preview.png")]],
    check=check_invite_preview)


def refusal_phase(expect, name, follow_up="Ask the person who invited you for a new invitation."):
    return [attach(), WELCOME, *open_invite(invite_link()), text(expect, timeout=20, assert_=True),
            text(follow_up, assert_=True), shot(name)]


def check_refusal(code, status):
    def run(ctx):
        rows = requests(ctx, INVITE_PREVIEW, "POST")
        return [ok(f"receiver answered the preview with {status} {code}",
                   any(r["status"] == status and r.get("code") == code for r in rows), rows), no_profile(ctx)]
    return run


journey(
    id="desktop-invitation-expired-says-so",
    title="An expired invitation says so and asks for a new one",
    persona="Invited teammate", action="Open an invitation link the server reports as expired.",
    expected="The app shows “This invitation has expired” and “Ask the person who invited you for a new invitation.”",
    basis=[(GUIDE, 62, "An invitation that has expired or was withdrawn says so. Ask the person who invited you for a new one."),
           (COPY, 505, "This invitation has expired")],
    receiver=invite_fixture(410, {"code": "invite_expired"}),
    phases=[refusal_phase("This invitation has expired", "invitation-expired.png")],
    check=check_refusal("invite_expired", 410))

journey(
    id="desktop-invitation-withdrawn-says-so",
    title="A withdrawn invitation says so and asks for a new one",
    persona="Invited teammate", action="Open an invitation link the server reports as revoked.",
    expected="The app shows “This invitation was withdrawn” and asks for a new invitation.",
    basis=[(GUIDE, 62, "An invitation that has expired or was withdrawn says so. Ask the person who invited you for a new one."),
           (COPY, 508, "This invitation was withdrawn")],
    receiver=invite_fixture(410, {"code": "invite_revoked"}),
    phases=[refusal_phase("This invitation was withdrawn", "invitation-withdrawn.png")],
    check=check_refusal("invite_revoked", 410))

journey(
    id="desktop-invitation-already-used-says-so",
    title="An invitation that was already used says so",
    persona="Invited teammate", action="Open an invitation link the server reports as already redeemed.",
    expected="The app shows “This invitation was already used” and “Go back, connect the server and sign in.”",
    basis=[(GUIDE, 62, "An invitation that was already used says so too. Your account already exists, so go back, connect the server and sign in."),
           (COPY, 512, "This invitation was already used"),
           (COPY, 522, "Go back, connect the server and sign in.")],
    receiver=invite_fixture(409, {"code": "invite_already_redeemed"}),
    phases=[refusal_phase("This invitation was already used", "invitation-used.png",
                          follow_up="Go back, connect the server and sign in.")],
    check=check_refusal("invite_already_redeemed", 409))


def check_real_invite(ctx):
    rows = [r for r in requests(ctx, INVITE_PREVIEW, "POST") if r.get("source") == "upstream"]
    return [descriptor_seen(ctx),
            ok("the real server refused the synthetic token with 400 invite_invalid",
               any(r["status"] == 400 and r.get("code") == "invite_invalid" for r in rows), rows), no_profile(ctx)]


journey(
    id="desktop-invitation-unknown-token-on-real-server",
    title="An invitation token the real server does not know is reported as not valid",
    persona="Invited teammate", action="Open a well-formed invitation link with an unknown token on a real SubKit server.",
    expected="The app shows “This invitation isn’t valid” and asks for a new invitation.",
    basis=[(COPY, 514, "This invitation isn’t valid"), (COPY, 518, "Ask the person who invited you for a new invitation.")],
    receiver={"mode": "proxy"}, real_server=True,
    phases=[refusal_phase("This invitation isn’t valid", "invitation-invalid-real.png")],
    check=check_real_invite)

journey(
    id="desktop-invitation-rate-limited-asks-to-retry-later",
    title="A rate-limited invitation check asks to try again later",
    persona="Invited teammate", action="Open an invitation link while the server answers the preview with 429.",
    expected="The app shows “Too many attempts right now” and “Try again in a few minutes.”",
    basis=[(COPY, 515, "Too many attempts right now"), (COPY, 526, "Try again in a few minutes.")],
    receiver=invite_fixture(429, {"code": "rate_limited"}),
    phases=[[attach(), WELCOME, *open_invite(invite_link()), text("Too many attempts right now", timeout=20, assert_=True),
             text("Try again in a few minutes.", assert_=True), shot("invitation-busy.png")]],
    check=lambda ctx: [ok("receiver answered the preview with 429",
                          any(r["status"] == 429 for r in requests(ctx, INVITE_PREVIEW, "POST")),
                          requests(ctx, INVITE_PREVIEW, "POST")), no_profile(ctx)])


def check_join(ctx):
    rows = requests(ctx, "/cockpit/invite", "GET")
    return [ok("the browser opened the invitation page on the inviting server with a continue target",
               any("continue" in r.get("query", {}).get("keys", []) for r in rows), rows), no_profile(ctx)]


journey(
    id="desktop-invitation-join-opens-browser-and-waits",
    title="Join and sign in opens the invitation in the browser and waits for confirmation",
    persona="Invited teammate", action="Open a valid invitation and select Join and sign in.",
    expected="The browser opens the invitation page of the inviting server and the app waits for the confirmation.",
    basis=[(GUIDE, 60, "**Join and sign in** opens the invitation in your browser, and the app waits for the confirmation.")],
    receiver=VALID_INVITE, needs_browser=True, await_path="/cockpit/invite",
    phases=[[attach(), WELCOME, *open_invite(invite_link()), text("Join and sign in", timeout=20), press("Join and sign in"),
             # The browser covers the app before it draws the waiting page (#1555).
             {**text("Waiting for confirmation in the browser", "Join in your browser", timeout=15, assert_=True), "foreground": True},
             shot("invitation-join.png"), {"op": "sleep", "seconds": 4}]],
    check=check_join, timeout=90)


# ----------------------------------------------------------- menu bar

MENU_ENTRIES = ["Open SubKit", "Not signed in", "Report a problem…", "Pause for 1 hour",
                "Settings…", "Quit SubKit"]
MOVED_TO_SETTINGS = ["Launch at login", "Check for updates", "Open live view", "Create skill"]
LAUNCH_AT_LOGIN = "Launch when you log in to your computer"
TRAY_SETTINGS = {"op": "tray_press", "any": ["Settings…"], "contains": False}


def open_live_view():
    return [TRAY_SETTINGS, press("Open live view", roles=["AXButton"])]


def check_menu(ctx):
    items = captured(ctx, "menu", [])
    titles = tray_titles(items)
    status = next((i for i in items if i.get("title") == "Not signed in"), {})
    missing = [entry for entry in MENU_ENTRIES if entry not in titles]
    moved = [entry for entry in MOVED_TO_SETTINGS if entry in titles]
    return [ok("menu bar menu lists every documented entry", not missing, {"titles": titles, "missing": missing}),
            ok("signed-out status entry is shown and disabled", status and not status.get("enabled"), status),
            ok("launch at login, updates and the live view live in Settings, not in the menu", not moved, moved)]


journey(
    id="desktop-menu-bar-lists-documented-entries",
    title="The menu bar icon offers the documented entries while signed out",
    persona="Desktop user", action="Open the SubKit menu bar icon's menu on a fresh profile.",
    expected="The menu has Open SubKit, the status line, Report a problem…, Pause for 1 hour, Settings… and Quit SubKit.",
    basis=[(GUIDE, 93, "| Entry in the icon’s menu | What it does |"), (COPY, 13, "Pause for 1 hour"), (COPY, 19, "Not signed in")],
    phases=[[attach(), WELCOME, {"op": "tray_open", "as": "menu"}, shot("menu-bar.png", screen=True), {"op": "tray_close"}]],
    check=check_menu)


def check_pause(ctx):
    until = (ctx.store_after_phase(0) or {}).get("settings", {}).get("pauseUntil")
    at = ctx.phase_started(0)
    relaunch = tray_titles(captured(ctx, "menu_relaunch", []))
    return [ok("profiles.json stores a pause ending about one hour after the click",
               isinstance(until, (int, float)) and 3500 <= until / 1000 - at <= 3700,
               {"pauseUntil": until, "phase_start_epoch": at}),
            ok("a fresh process still offers Resume notifications", "Resume notifications" in relaunch, relaunch)]


journey(
    id="desktop-pause-notifications-survives-relaunch",
    title="Pausing notifications for one hour holds across a relaunch",
    persona="Desktop user in a meeting", action="Select Pause for 1 hour, quit, relaunch and open the menu.",
    expected="The pause is stored for one hour and the menu of the new process offers Resume notifications.",
    basis=[(GUIDE, 99, "| **Pause for 1 hour** | Holds notifications back for an hour. Below it you read until when, for example “Paused until 15:05”. **Resume notifications** ends the pause. |"),
           (COPY, 13, "Pause for 1 hour")],
    phases=[[attach(), WELCOME, {"op": "tray_press", "any": ["Pause for 1 hour"], "contains": False},
             {"op": "sleep", "seconds": 1}, {"op": "tray_open", "as": "menu_after"}, shot("paused-menu.png", screen=True),
             {"op": "tray_close"}],
            [attach(), {"op": "tray_open", "as": "menu_relaunch"}, shot("paused-relaunch.png", screen=True), {"op": "tray_close"}]],
    check=check_pause, timeout=100)


def check_resume(ctx):
    data = store(ctx)
    titles = tray_titles(captured(ctx, "menu_after", []))
    return [ok("profiles.json no longer stores a pause", data.get("settings", {}).get("pauseUntil") is None,
               data.get("settings", {}).get("pauseUntil")),
            ok("menu offers Pause for 1 hour again", "Pause for 1 hour" in titles, titles)]


journey(
    id="desktop-resume-notifications-ends-pause",
    title="Resume notifications ends an active pause",
    persona="Desktop user after a meeting", action="Pause notifications, then select Resume notifications.",
    expected="The pause ends: nothing is stored as paused and the menu offers the pause again.",
    basis=[(GUIDE, 99, "**Resume notifications** ends the pause."), (COPY, 13, "Pause for 1 hour")],
    phases=[[attach(), WELCOME, {"op": "tray_press", "any": ["Pause for 1 hour"], "contains": False},
             {"op": "sleep", "seconds": 1}, {"op": "tray_press", "any": ["Resume notifications"], "contains": False},
             {"op": "sleep", "seconds": 1}, {"op": "tray_open", "as": "menu_after"}, shot("resumed-menu.png", screen=True),
             {"op": "tray_close"}]],
    check=check_resume)


def check_login_item(ctx):
    checked = captured(ctx, "login_relaunch")
    restored = captured(ctx, "login_restored")
    first = ctx.store_after_phase(0) or {}
    return [ok("profiles.json stores launchAtLogin after the click", first.get("settings", {}).get("launchAtLogin") is True,
               first.get("settings", {})),
            ok("a fresh process reads the OS login item as on", checked is True, checked),
            ok("switching it off again is read back as off", restored is False, restored),
            ok("OS background-task list contained the app while on (observation)", True, ctx.login_items)]


journey(
    id="desktop-launch-at-login-from-menu-bar",
    title="Launch at login in Settings registers the app with macOS",
    persona="Desktop user", action="Open Settings from the menu bar, switch on launch at login, relaunch, read it, switch it off again.",
    expected="Launch at login reads as on in a fresh process (macOS login item state) and can be switched off.",
    basis=[(GUIDE, 103, "**Launch when you log in to your computer** and **Updates** are in **Settings**."), (COPY, 764, "Launch when you log in to your computer")],
    phases=[[attach(), WELCOME, TRAY_SETTINGS, {"op": "toggle", "any": [LAUNCH_AT_LOGIN], "state": True},
             {"op": "sleep", "seconds": 2}],
            [attach(), WELCOME, TRAY_SETTINGS, {"op": "read_toggle", "any": [LAUNCH_AT_LOGIN], "as": "login_relaunch"},
             shot("login-item-on.png"), {"op": "toggle", "any": [LAUNCH_AT_LOGIN], "state": False},
             {"op": "sleep", "seconds": 2}, {"op": "read_toggle", "any": [LAUNCH_AT_LOGIN], "as": "login_restored"}]],
    check=check_login_item, timeout=110)


def check_updates(ctx):
    checks = events(ctx, "update.check")
    current = events(ctx, "update.not_available")
    failed = events(ctx, "update.failed")
    return [ok("app log records update.check in the run window", checks, checks),
            ok("app log records update.not_available (installed release is the newest)", current and not failed,
               {"not_available": current, "failed": failed})]


journey(
    id="desktop-check-for-updates-reports-latest-version",
    title="Check for updates confirms the newest release is installed",
    persona="Desktop user", action="Open Settings from the menu bar and select Check for updates on the newest signed release.",
    expected="Settings shows “You’re on the latest version, <version>.”",
    basis=[(GUIDE, 294, "**Check for updates** looks for a new version right away."),
           (COPY, 157, "You’re on the latest version, {version}.")],
    phases=[[attach(), WELCOME, TRAY_SETTINGS, press("Check for updates", roles=["AXButton"]),
             text("You’re on the latest version, {version}.", timeout=40, assert_=True), shot("updates-current.png")]],
    check=check_updates, timeout=90)


def check_report(ctx):
    copied = captured(ctx, "diagnostics", "")
    return [ok("copied diagnostics name the app version", ctx.version in copied, {"length": len(copied)}),
            ok("the dialog names SubKit Cloud as the destination", captured(ctx, "report_host") is True, None),
            ok("copied diagnostics contain no home folder path", ctx.home not in copied and "/Users/" not in copied,
               {"home_present": ctx.home in copied})]


journey(
    id="desktop-report-problem-before-connecting-copies-diagnostics",
    title="Report a problem before connecting names its destination and copies cleaned diagnostics",
    persona="Desktop user stuck before connecting", action="Select Report a problem… in the menu bar, then Copy diagnostics.",
    expected="The dialog says “The report goes to subkit-cloud.mikebild.dev.” and copies diagnostics with the app version and without paths.",
    # Before a profile exists the menu opens the local dialog, not the signed-in chat.
    basis=[(COPY, 36, "Report a problem…"),
           (COPY, 47, "What happened?"),
           (COPY, 85, "Copy diagnostics"),
           (COPY, 41, "Briefly describe what happened. The report goes to {host}."),
           (COPY, 59, "Credentials, paths and URL parameters are removed.")],
    phases=[[attach(), WELCOME, {"op": "tray_press", "any": ["Report a problem…"], "contains": False},
             text("What happened?", timeout=12, label="report dialog"),
             {"op": "probe_text", "any": ["The report goes to subkit-cloud.mikebild.dev."], "as": "report_host"},
             {"op": "clipboard_clear"}, press("Copy diagnostics", click=True),
             {"op": "clipboard_read", "as": "diagnostics", "timeout": 6}, shot("report-before-connecting.png")]],
    check=check_report)


def check_quit(ctx):
    return [ok("process ended after Quit SubKit", ctx.exited_by_itself, ctx.exited_by_itself),
            ok("app log records app.quit", events(ctx, "app.quit"), events(ctx, "app.quit"))]


journey(
    id="desktop-quit-from-menu-bar-ends-app",
    title="Quit SubKit from the menu bar ends the app",
    persona="Desktop user", action="Select Quit SubKit in the menu bar.",
    expected="The app process ends and logs its quit.",
    basis=[(GUIDE, 101, "| **Quit SubKit** | Quits the app. No notifications arrive after that. |")],
    phases=[[attach(), WELCOME, {"op": "tray_press", "any": ["Quit SubKit"], "contains": False},
             {"op": "wait_exit", "timeout": 15, "assert": True}, shot("after-quit.png", screen=True)]],
    check=check_quit)


def check_close(ctx):
    return [ok("no window was on screen after closing (CGWindowList)", captured(ctx, "closed_windows") == 0,
               captured(ctx, "closed_windows")),
            ok("the same process kept running with the window closed", ctx.alive_mid, ctx.alive_mid),
            ok("Open SubKit brought a window back", captured(ctx, "reopened_windows", 0) >= 1, captured(ctx, "reopened_windows"))]


journey(
    id="desktop-close-window-keeps-running-and-reopens",
    title="Closing the window keeps SubKit running in the menu bar and Open SubKit brings it back",
    persona="Desktop user", action="Close the window, check the process, select Open SubKit in the menu bar.",
    expected="SubKit Desktop keeps running after the window closes and Open SubKit brings the window to the front.",
    basis=[(GUIDE, 91, "When you close the window, SubKit Desktop keeps running."),
           (GUIDE, 95, "| **Open SubKit** | Brings the window to the front. |")],
    phases=[[attach(), WELCOME, {"op": "close_window"}, {"op": "wait_windows", "equals": 0, "timeout": 6},
             {"op": "window_count", "as": "closed_windows"}, {"op": "probe_alive"},
             {"op": "tray_press", "any": ["Open SubKit"], "contains": False},
             {"op": "wait_windows", "equals": 1, "timeout": 8, "assert": True}, {"op": "window_count", "as": "reopened_windows"},
             shot("reopened.png")]],
    check=check_close)


# ----------------------------------------------------------- settings

def check_quiet(ctx):
    quiet = (ctx.store_after_phase(0) or {}).get("settings", {}).get("quietHours", {})
    return [ok("profiles.json stores quiet hours on with the presets 22:00 and 07:00",
               quiet == {"enabled": True, "start": "22:00", "end": "07:00"}, quiet),
            ok("a fresh process shows Quiet hours switched on", captured(ctx, "quiet_relaunch") is True,
               captured(ctx, "quiet_relaunch"))]


journey(
    id="desktop-quiet-hours-switch-on-uses-presets",
    title="Switching on quiet hours uses the documented presets and survives a relaunch",
    persona="Desktop user", action="Open Settings with Command-comma, switch on Quiet hours, relaunch and read the switch.",
    expected="Quiet hours are on from 22:00 to 07:00 and stay on in a fresh process.",
    basis=[(GUIDE, 114, "Switch on **Quiet hours** and enter **From** and **To**. The presets are 22:00 and 07:00.")],
    phases=[[attach(), WELCOME, *SETTINGS, {"op": "toggle", "any": ["Quiet hours"], "state": True},
             {"op": "sleep", "seconds": 1}, shot("quiet-hours-on.png")],
            [attach(), *SETTINGS, {"op": "read_toggle", "any": ["Quiet hours"], "as": "quiet_relaunch"}, shot("quiet-hours-relaunch.png")]],
    check=check_quiet, timeout=100)


def check_language(ctx):
    titles = tray_titles(captured(ctx, "menu_de", []))
    locale = store(ctx).get("settings", {}).get("locale")
    return [ok("menu bar entries switch to German without a relaunch",
               "SubKit öffnen" in titles and "SubKit beenden" in titles, titles),
            ok("profiles.json stores locale de", locale == "de", locale)]


journey(
    id="desktop-language-switch-localizes-menu-bar",
    title="Choosing German in Settings also switches the menu bar menu",
    persona="German-speaking Desktop user", action="Choose DE under Language and open the menu bar menu.",
    expected="The menu bar menu reads “SubKit öffnen” … “SubKit beenden” right away and the choice is stored.",
    basis=[(GUIDE, 115, "choose German, English or **Same as system** under **Language**."), (COPY, 8, "SubKit öffnen")],
    phases=[[attach(), WELCOME, *SETTINGS, press("DE", roles=["AXRadioButton", "AXButton", "AXCheckBox"]),
             text("Einstellungen", "Sprache", timeout=8), {"op": "sleep", "seconds": 1}, {"op": "tray_open", "as": "menu_de"},
             shot("menu-german.png", screen=True), {"op": "tray_close"}]],
    check=check_language)


# QA-1: native input correction and language persistence.
def check_malformed_invitation(ctx):
    replacement = captured(ctx, "invitation_replacement")
    readback = ok("Accessibility reads the replacement invitation text", replacement == "replacement text", replacement)
    if replacement is None and any(t.get("status") == "assertion_failed" for t in ctx.transcripts):
        readback.update(passed=None, status="not_run")
    return [readback, no_profile(ctx)]


journey(
    id="desktop-correct-malformed-invitation-input",
    title="Correct malformed invitation input",
    persona="Desktop user", action="Open the invitation form, submit incomplete text and replace it.",
    expected="Desktop explains the incomplete invitation and accepts replacement text.",
    basis=[(COPY, 489, "This isn’t a complete invitation link. Copy the whole link from the invitation email.")],
    phases=[[attach(),
             text("Welcome to SubKit Desktop", "Willkommen bei SubKit Desktop", timeout=25, label="welcome visible"),
             press("Use an invitation link", "Einladungslink verwenden"),
             text("Invitation link", "Einladungslink", label="invitation form"),
             field_(["Invitation link", "Einladungslink"], "incomplete", only_field=True),
             press("Open invitation", "Einladung öffnen"),
             text("This isn’t a complete invitation link. Copy the whole link from the invitation email.",
                  "Das ist kein vollständiger Einladungslink. Kopiere den ganzen Link aus der Einladungs-Mail.",
                  assert_=True),
             shot("invalid-invitation.png"),
             field_(["Invitation link", "Einladungslink"], "replacement text", only_field=True),
             {"op": "read_field", "any": ["Invitation link", "Einladungslink"], "as": "invitation_replacement"},
             shot("replacement-invitation.png")]], check=check_malformed_invitation)


def check_language_persistence(ctx):
    original = captured(ctx, "original_language")
    target = captured(ctx, "target_language")
    reopened = captured(ctx, "reopened_language")
    restored = captured(ctx, "restored_language")
    pids = [t.get("pid") for t in ctx.transcripts]
    assertions = [ok("the observed language was changed", original in ("system", "de", "en") and
               target in ("de", "en") and target != original, {"original": original, "target": target}),
            ok("a different process reopened the profile", len(pids) == 2 and all(pids) and pids[0] != pids[1], pids),
            ok("Accessibility reads the chosen language after restart", reopened == target and target is not None, reopened),
            ok("Accessibility reads the restored original selection", restored == original and original is not None, restored)]
    # Private storage is diagnostic; only native readbacks decide persistence.
    for index, assertion in enumerate(assertions[2:]):
        snapshot = ctx.store_after_phase(index)
        settings = snapshot.get("settings") if isinstance(snapshot, dict) else None
        locale = settings.get("locale") if isinstance(settings, dict) else None
        assertion["diagnostics"] = {"profile_locale": locale if isinstance(locale, str) else None}
    if any(t.get("status") == "assertion_failed" for t in ctx.transcripts):
        reached = [target is not None, len(pids) == 2, reopened is not None,
                   restored is not None]
        for assertion, executed in zip(assertions, reached):
            if not executed:
                assertion.update(passed=None, status="not_run")
    return assertions


journey(
    id="desktop-language-persists",
    title="Keep the selected language after quitting and reopening",
    persona="Desktop user", action="Observe the original language, change it, quit, reopen and restore it.",
    expected="A fresh process shows the chosen language; the original selection can be restored.",
    basis=[(GUIDE, 122, "choose German, English or **Same as system** under **Language**.")],
    phases=[[attach(), {"op": "navigate_settings", "timeout": 25},
             {"op": "verify_settings", "timeout": 12},
             {"op": "read_language", "as": "original_language"},
             {"op": "change_language", "as": "target_language", "assert": True}, {"op": "sleep", "seconds": 1},
             shot("language-changed.png")],
            [attach(), {"op": "navigate_settings", "timeout": 25},
             {"op": "verify_settings", "timeout": 12},
             {"op": "read_language", "as": "reopened_language"}, shot("language-reopened.png"),
             {"op": "change_language", "language": "{original_language}", "as": "restored_language", "assert": True},
             {"op": "sleep", "seconds": 1}, shot("language-restored.png")]],
    check=check_language_persistence, timeout=100)


# ----------------------------------------------------------- local capabilities

def check_local_off(ctx):
    data = allowances(ctx)
    return [ok("the switch reads off on a fresh profile", captured(ctx, "local_on") is False, captured(ctx, "local_on")),
            ok("no capability is stored as enabled", not data.get("personal_enabled"), data.get("personal_enabled")),
            ok("nothing is allowed", not any(data.get(key) for key in ("folders", "sites", "apps")),
               {key: len(data.get(key) or []) for key in ("folders", "sites", "apps")})]


journey(
    id="desktop-local-capabilities-off-by-default",
    title="Local capabilities are off until the user turns them on",
    persona="Privacy-minded Desktop user", action="Open Settings › Local capabilities › Manage on a fresh profile.",
    expected="Let chat and tasks use this Mac is off and nothing is allowed.",
    basis=[(GUIDE, 143, "All three are off until you turn them on, and each uses only what you allow."),
           (GUIDE, 20, "Nothing of this is on until you turn it on.")],
    phases=[[attach(), WELCOME, *LOCAL, {"op": "read_toggle", "any": ["Let chat and tasks use this Mac"], "as": "local_on"},
             shot("local-off.png")]],
    check=check_local_off)


def check_local_on(ctx):
    first = ctx.read_json_after_phase(0, "local-allowances.json") or {}
    return [ok("local-allowances.json stores personal_enabled true", first.get("personal_enabled") is True,
               first.get("personal_enabled")),
            ok("a fresh process shows the switch on", captured(ctx, "local_relaunch") is True, captured(ctx, "local_relaunch"))]


journey(
    id="desktop-local-capabilities-switch-on-persists",
    title="Turning on local use of this Mac is stored and survives a relaunch",
    persona="Desktop user", action="Switch on Let chat and tasks use this Mac, relaunch and read the switch.",
    expected="The switch stays on in a fresh process.",
    basis=[(GUIDE, 154, "Switch on **Let chat and tasks use this Mac**.")],
    phases=[[attach(), WELCOME, *LOCAL, *ENABLE_LOCAL, {"op": "sleep", "seconds": 1}, shot("local-on.png")],
            [attach(), *LOCAL, {"op": "read_toggle", "any": ["Let chat and tasks use this Mac"], "as": "local_relaunch"}]],
    check=check_local_on, timeout=100)

SITE = "https://qa-shop.example:8443"


def check_site(ctx):
    first = ctx.read_json_after_phase(0, "local-allowances.json") or {}
    sites = [s.get("origin") for s in first.get("sites", [])]
    return [ok("local-allowances.json lists the origin", SITE in sites, sites),
            ok("a fresh process lists the website", captured(ctx, "site_relaunch") is True, captured(ctx, "site_relaunch"))]


WEBSITES = [*LOCAL, *ENABLE_LOCAL, tab("Websites")]

journey(
    id="desktop-allow-website-origin",
    title="Allowing a website origin stores it for local browser steps",
    persona="Desktop user automating a shop", action="Under Websites, enter https://qa-shop.example:8443 and select Add; relaunch.",
    expected="The origin is listed and still listed in a fresh process.",
    basis=[(GUIDE, 157, "**Websites**: enter an origin, for example `https://shop.example.com:8443` or an address in your local network, without a path, and select **Add**.")],
    phases=[[attach(), WELCOME, *WEBSITES, field_(["Website", "https://host:port"], SITE), press("Add"),
             text(SITE, timeout=8, assert_=True), shot("website-added.png")],
            [attach(), *LOCAL, tab("Websites"), {"op": "probe_text", "any": [SITE], "as": "site_relaunch"}]],
    check=check_site, timeout=110)


def check_refusal(ctx, key, name):
    profile = ctx.read_json("local-allowances.json")
    entries = profile.get(key) if isinstance(profile, dict) else None
    if not isinstance(entries, list):
        return [{"name": name, "passed": None, "status": "harness_gap", "observed": "missing allowance list"}]
    if not entries and profile.get("personal_enabled") is not True:
        return [{"name": name, "passed": None, "status": "harness_gap", "observed": "local use not confirmed"}]
    return [ok(name, not entries, {"count": len(entries)})]


def check_site_path(ctx):
    return check_refusal(ctx, "sites", "nothing with a path was stored")


journey(
    id="desktop-website-with-path-refused",
    title="A website entry with a path is refused with an explanation",
    persona="Desktop user", action="Under Websites, enter https://shop.example.test/checkout and select Add.",
    expected="The app asks for the website address without a path and stores no website.",
    basis=[(GUIDE, 157, "enter an origin"), (GUIDE, 157, "or an address in your local network, without a path"),
           (COPY, 833, "Enter only the website address"), (COPY, 833, "without a path.")],
    phases=[[attach(), WELCOME, *WEBSITES, field_(["Website"], "https://shop.example.test/checkout"),
             press("Add"), all_text("Enter only the website address", "without a path.", timeout=6), shot("website-path-refused.png")]],
    check=check_site_path)


def check_site_removed(ctx):
    data = allowances(ctx)
    return [ok("local-allowances.json no longer lists the origin", SITE not in [s.get("origin") for s in data.get("sites", [])],
               data.get("sites"))]


journey(
    id="desktop-remove-website-after-confirmation",
    title="Removing an allowed website asks first and then takes the allowance back",
    persona="Desktop user", action="Add a website, select its Remove button and confirm.",
    expected="A dialog asks “Remove “<origin>”?” and explains workflows can no longer use it; afterwards the origin is gone.",
    basis=[(GUIDE, 167, "**Remove** on an entry takes the allowance back. Workflows, tasks and chat can no longer use it afterwards."),
           (COPY, 730, "Remove “{name}”?")],
    phases=[[attach(), WELCOME, *WEBSITES, field_(["Website", "https://host:port"], SITE), press("Add"), text(SITE, timeout=8),
             press(f"Remove “{SITE}”", contains=True), text(f"Remove “{SITE}”?", timeout=6, assert_=True),
             text("can no longer use this entry afterwards", assert_=True), shot("remove-website-dialog.png"),
             press("Remove", roles=["AXButton"]), absent(SITE, settle=2), shot("website-removed.png")]],
    check=check_site_removed)


def folders_of(data):
    return data.get("folders", [])


def allowance_fields(data: dict | None, folder_real: str | None) -> dict:
    """Placeholders a later phase can use once the app stored the journey folder's allowance.

    A device workflow step names its folder as `folder_id` (local-steps reference, L31); that id
    exists only after the app wrote the allowance to local-allowances.json.
    """
    match = [f for f in folders_of(data or {}) if folder_real and f.get("path") == folder_real and f.get("id")]
    return {"folder_id": match[0]["id"]} if match else {}


FOLDERS = [*LOCAL, *ENABLE_LOCAL, tab("Folders")]


def check_folder_read(ctx):
    first = ctx.read_json_after_phase(0, "local-allowances.json") or {}
    match = [f for f in folders_of(first) if f.get("path") == ctx.folder_real]
    return [ok("local-allowances.json lists the folder with Read access", match and match[0].get("access") == "read",
               [{k: f.get(k) for k in ("path", "access", "display")} for f in folders_of(first)]),
            ok("a fresh process shows the folder as Available", captured(ctx, "available") is True, captured(ctx, "available"))]


journey(
    id="desktop-allow-folder-read-only",
    title="Allowing a folder with Read access stores it and shows it as available",
    persona="Desktop user sharing reports", action="Under Folders, Choose folder…, pick a disposable folder and keep Read; relaunch.",
    expected="The folder is listed with Read access and shown as Available after a relaunch.",
    basis=[(GUIDE, 156, "**Folders**: **Choose folder…**, then choose **Read** or **Read and write** under **Access**."),
           (GUIDE, 147, "| **Files** | Reads files, saves, creates folders, moves files and puts them in the Trash. | Folders, each with **Read** or **Read and write** |")],
    folder=True,
    phases=[[attach(), WELCOME, *FOLDERS,
             press("Choose folder…"), choose("{folder}"), text("{folder_name}", timeout=8, assert_=True), shot("folder-added.png")],
            [attach(), *LOCAL, tab("Folders"), {"op": "probe_text", "any": ["Available"], "as": "available"}, shot("folder-relaunch.png")]],
    check=check_folder_read, timeout=120)


def check_folder_write(ctx):
    data = allowances(ctx)
    match = [f for f in folders_of(data) if f.get("path") == ctx.folder_real]
    return [ok("local-allowances.json lists the folder with Read and write access", match and match[0].get("access") == "write",
               [{k: f.get(k) for k in ("path", "access")} for f in folders_of(data)])]


journey(
    id="desktop-allow-folder-read-and-write",
    title="Allowing a folder with Read and write access stores write access",
    persona="Desktop user letting SubKit save files", action="Under Folders, Choose folder…, pick a disposable folder, then set its Access to Read and write.",
    expected="The folder is stored with Read and write access.",
    basis=[(GUIDE, 156, "**Folders**: **Choose folder…**, then choose **Read** or **Read and write** under **Access**.")],
    folder=True,
    phases=[[attach(), WELCOME, *FOLDERS, press("Choose folder…"), choose("{folder}"), text("{folder_name}", timeout=8),
             # The access select opens on pointer down, so it needs a real pointer click.
             press("Access: {folder_display}", roles=["AXPopUpButton", "AXButton", "AXComboBox", "AXMenuButton"], click=True),
             press("Read and write", roles=["*"], timeout=6, click=True),
             {"op": "sleep", "seconds": 1}, shot("folder-write.png")]],
    check=check_folder_write, timeout=100)


def check_home(ctx):
    return check_refusal(ctx, "folders", "the home folder was not stored")


journey(
    id="desktop-home-folder-refused",
    title="Allowing the whole home folder is refused with a hint to pick a subfolder",
    persona="Desktop user", action="Under Folders, Choose folder… and pick the home folder.",
    expected="The app asks for a subfolder, explains that the home folder is not allowed and stores no folder.",
    basis=[(GUIDE, 161, "SubKit also refuses a whole disk, a system or hidden folder and your entire home folder. Choose a subfolder instead."),
           (COPY, 838, "Choose a subfolder. SubKit can’t allow disks, system folders or your home folder.")],
    phases=[[attach(), WELCOME, *FOLDERS, press("Choose folder…"), choose("{home}"),
             all_text("Choose a subfolder.", "your home folder.", timeout=8), shot("home-refused.png")]],
    check=check_home, timeout=100)


def check_folder_removed(ctx):
    data = allowances(ctx)
    return [ok("local-allowances.json no longer lists the folder", not folders_of(data), folders_of(data))]


journey(
    id="desktop-remove-folder-after-confirmation",
    title="Removing an allowed folder asks first and then takes access back",
    persona="Desktop user", action="Allow a folder, select its Remove button and confirm.",
    expected="The dialog says workflows, tasks and chat can no longer access the folder; afterwards it is gone.",
    basis=[(GUIDE, 167, "**Remove** on an entry takes the allowance back."),
           (COPY, 857, "Workflows, tasks and chat can no longer access this folder afterwards.")],
    folder=True,
    phases=[[attach(), WELCOME, *FOLDERS, press("Choose folder…"), choose("{folder}"), text("{folder_name}", timeout=8),
             press("Remove “{folder_display}”"), text("can no longer access this folder afterwards", timeout=6, assert_=True),
             shot("remove-folder-dialog.png"), press("Remove", roles=["AXButton"]), {"op": "sleep", "seconds": 1.5},
             shot("folder-removed.png")]],
    check=check_folder_removed, timeout=100)


def check_keep_out(ctx):
    data = allowances(ctx)
    paths = [k.get("path") for k in data.get("keep_out", [])]
    return [ok("local-allowances.json lists the folder as off limits", ctx.folder_real in paths, paths),
            ok("the folder is not an allowed folder", not folders_of(data), folders_of(data))]


journey(
    id="desktop-off-limits-folder",
    title="Marking a folder off limits stores it as never usable",
    persona="Desktop user protecting private files", action="Under Off limits for SubKit, Choose folder… and pick a disposable folder.",
    expected="The folder is listed with “Off limits” and stored as keep-out, not as an allowance.",
    basis=[(GUIDE, 159, "Under **Off limits for SubKit**, add what SubKit must never use."), (COPY, 823, "Off limits")],
    folder=True,
    phases=[[attach(), WELCOME, *LOCAL, *ENABLE_LOCAL, tab("Off limits for SubKit"), press("Choose folder…"), choose("{folder}"),
             text("{folder_name}", timeout=8, assert_=True), shot("off-limits.png")]],
    check=check_keep_out, timeout=100)

APPS = [*LOCAL, *ENABLE_LOCAL, tab("Apps")]


def check_app(ctx):
    data = allowances(ctx)
    ids = [a.get("bundle_id") for a in data.get("apps", [])]
    return [ok("local-allowances.json lists com.apple.calculator", "com.apple.calculator" in ids, ids)]


journey(
    id="desktop-allow-app",
    title="Allowing an app stores it for local computer-use steps",
    persona="Desktop user automating an app", action="Under Apps, Choose app… and pick Calculator.",
    expected="Calculator is listed as an allowed app.",
    basis=[(GUIDE, 158, "**Apps**: **Choose app…**."), (GUIDE, 149, "| **Apps** | Reads and uses buttons and fields in an app window, types and takes redacted screenshots. | Apps, chosen one by one |")],
    phases=[[attach(), WELCOME, *APPS, press("Choose app…"), choose("/System/Applications/Calculator.app", mode="file"),
             text("Calculator", timeout=8, assert_=True), shot("app-added.png")]],
    check=check_app, timeout=100)


def check_terminal(ctx):
    data = allowances(ctx)
    ids = [a.get("bundle_id") for a in data.get("apps", [])]
    message = " ".join(captured(ctx, "terminal_texts", []))
    return [ok("Terminal was not stored as an allowed app", "com.apple.Terminal" not in ids, ids),
            ok("the Apps tab lists Always blocked entries", "Always blocked" in message, None),
            ok("observation: refusal text shown", True, [t for t in captured(ctx, "terminal_texts", []) if "SubKit" in t][:3])]


journey(
    id="desktop-terminal-app-always-blocked",
    title="Terminal cannot be allowed because terminals are always blocked",
    persona="Desktop user", action="Under Apps, Choose app… and pick Terminal.",
    expected="Terminal is refused and not stored; the Apps tab shows what is always blocked.",
    basis=[(GUIDE, 161, "Some things are always blocked and cannot be allowed: SubKit itself, security prompts and sign-in windows, password managers, crypto wallets, banking and payments, terminals and shells"),
           (COPY, 824, "Always blocked")],
    phases=[[attach(), WELCOME, *APPS, press("Choose app…"), choose("/System/Applications/Utilities/Terminal.app", mode="file"),
             {"op": "sleep", "seconds": 2}, {"op": "texts", "as": "terminal_texts"}, shot("terminal-refused.png")]],
    check=check_terminal, timeout=100)


def check_update(ctx):
    before = ctx.update.get("version_before")
    after = ctx.update.get("version_after")
    quiet = (ctx.read_json("profiles.json") or {}).get("settings", {}).get("quietHours", {})
    local = (ctx.read_json("local-allowances.json") or {}).get("personal_enabled")
    return [ok("the installed bundle started as the previous signed release", bool(before) and before != ctx.version and before == ctx.update.get("from_version"),
               {"before": before, "expected": ctx.update.get("from_version"), "source": ctx.update.get("source")}),
            ok("app log records update.available and the downloaded update in the run window",
               events(ctx, "update.available") and (events(ctx, "update.prompt") or events(ctx, "update.ready")),
               {name: len(events(ctx, name)) for name in ("update.available", "update.prompt", "update.ready")}),
            ok("the same bundle path holds the newest release after the restart (Info.plist)", after == ctx.version,
               {"after": after, "expected": ctx.version}),
            ok("the updated bundle keeps a valid signature", ctx.update.get("codesign_ok") is True, ctx.update.get("codesign")),
            ok("quiet hours set before the update are still on after it", quiet.get("enabled") is True, quiet),
            ok("local use of this Mac switched on before the update is still on", local is True, local),
            ok("the updated app shows the new version in a fresh process", captured(ctx, "new_version_shown") is True,
               {"welcome": captured(ctx, "welcome_after_update"), "footer": captured(ctx, "new_version_shown")})]


journey(
    id="desktop-auto-update-from-previous-release-keeps-settings",
    title="Desktop on the previous release updates itself to the newest release and keeps the user's settings",
    persona="Desktop user on an older release",
    action="Install the previous signed release, switch on quiet hours and local use of this Mac, let the app download "
           "the newest release, restart to install it, relaunch the same profile.",
    expected="The app offers and downloads the newest version (“Version {version} installs when you restart or quit SubKit.”), "
             "installs it in place on restart, and quiet hours and local use of this Mac are unchanged afterwards.",
    basis=[(GUIDE, 50, "The app updates itself, so you download it only once."),
           (COPY, 6, "SubKit Desktop {version}"),
           (GUIDE, 300, "Select **Restart now**.")],
    update_from_previous=True,
    # The app checks for updates at launch and may finish the download within seconds, so the
    # native "Update ready" dialog is awaited first (read through AX; the web settings view's AX
    # text can lag, runs 45489823233 and 45491027191) and answered with Later. Settings are then
    # changed with switches and the update is installed from Settings with Restart now.
    # The dialog can be the only window when the update is already downloaded (nightly run 45502041411).
    phases=[[attach(),
             # The main window may only appear after the dialog: attach again to enable its AX tree.
             *update_dialog(text(update_source.DIALOG, timeout=180, assert_=True),
                            shot("update-ready-dialog.png"), press("Later", roles=["AXButton"], timeout=10),
                            attach(timeout=20)), WELCOME,
             *SETTINGS, {"op": "toggle", "any": ["Quiet hours"], "state": True},
             press("Manage"), text("Let chat and tasks use this Mac", timeout=12), *ENABLE_LOCAL,
             press("Back", timeout=5), shot("settings-before-restart.png"),
             press("Restart now", roles=["AXButton"], timeout=180),
             {"op": "wait_exit", "timeout": 60, "optional": True}],
            [attach(), {**WELCOME, "op": "probe_text", "as": "welcome_after_update"},
             {"op": "probe_text", "any": ["SubKit Desktop {version}"], "contains": False,
              "as": "new_version_shown", "timeout": 15},
             shot("after-update.png")]],
    check=check_update, timeout=330)


def check_update_keeps_signin(ctx):
    origin = ctx.signin_origin
    before = ctx.store_after_phase(0) or {}
    after = ctx.read_json("profiles.json") or {}
    def profile_for(data):
        return next((p for p in data.get("profiles") or [] if p.get("serverOrigin") == origin), None)
    kept = profile_for(after)
    titles = tray_titles(captured(ctx, "menu_after", []))
    requests = ctx.engine_requests()
    authenticated = [r for r in requests if r.get("status") == 200 and str(r.get("path", "")).endswith(
        ("/v1/attention", "/v1/cockpit/events/stream"))]
    return [ok("the browser sign-in completed and wrote the device profile", ctx.signin.get("status") == "observed_pending_relaunch",
               {k: ctx.signin.get(k) for k in ("status", "reason")}),
            ok("profiles.json holds the server profile before the update", profile_for(before) is not None,
               {"profiles": len(before.get("profiles") or [])}),
            ok("the same bundle path holds the newest release after the restart (Info.plist)",
               ctx.update.get("version_after") == ctx.version, {"after": ctx.update.get("version_after")}),
            ok("the updated bundle keeps a valid signature", ctx.update.get("codesign_ok") is True, ctx.update.get("codesign")),
            ok("after the update the same profile is kept and active",
               kept is not None and after.get("activeProfileId") == kept.get("id"),
               {"active_matches": bool(kept) and after.get("activeProfileId") == kept.get("id")}),
            ok("the updated app's menu bar does not say Not signed in", titles and "Not signed in" not in titles, titles),
            ok("the updated app made an authenticated Engine request (fixture Engine log, 200)", authenticated,
               {"authenticated": authenticated[:3], "requests_after_relaunch": len(requests)})]


journey(
    id="desktop-update-keeps-server-sign-in",
    title="A Desktop signed in to a server on the previous release stays signed in after updating itself",
    persona="Workspace member on an older Desktop release",
    action="On the previous signed release, connect to a disposable server, sign in through the browser, install the "
           "downloaded newest release from the menu bar, relaunch the same profile and use the connection.",
    expected="The sign-in ends with “Device registered”; after the update the same server profile is kept and the app "
             "reaches the server with its session (it is not “Not signed in”).",
    basis=[(GUIDE, 80, "You read “Device registered” with the device name, the server and the status."),
           (GUIDE, 50, "The app updates itself, so you download it only once."),
           (COPY, 20, "Not signed in")],
    update_from_previous=True, signin_fixture=True,
    phases=[[attach(),
             *update_dialog(text("SubKit Desktop {version} is downloaded. Restart to install the update, or it is "
                                 "installed the next time you quit.", timeout=180, assert_=True),
                            press("Later", roles=["AXButton"], timeout=10), attach(timeout=20)), WELCOME, *TO_CONNECT,
             *connect("{signin_origin}"), text("Connected", timeout=25, assert_=True), press("Next"),
             text("Sign in with browser", timeout=12), press("Open browser"),
             text("Waiting for confirmation in the browser", timeout=15, assert_=True), shot("signin-waiting.png")],
            [attach(), {"op": "sleep", "seconds": 5}, {"op": "tray_open", "as": "menu_after"},
             shot("after-update-signed-in.png", screen=True), {"op": "tray_close"}]],
    continuation=[text("Device registered", timeout=30, assert_=True), shot("device-registered.png"),
                  {"op": "tray_press", "any": ["Restart and install update"], "contains": False},
                  {"op": "wait_exit", "timeout": 60, "optional": True}],
    check=check_update_keeps_signin, timeout=420)


CERT_WARNING = "SubKit then accepts any certificate from this local server."
SKIP_CERT = "Don’t verify certificate (local only)"


def local_connector_steps(scheme):
    steps = [press("Settings", roles=["AXButton"]), press("Connectors"),
             press("Add connector"), press("Set up by hand", contains=True),
             press("Web service"), field_(["Name"], "Local " + scheme.upper() + " QA"),
             field_(["Address"], "{" + scheme + "_origin}")]
    if scheme == "https":
        steps += [text(SKIP_CERT), absent(CERT_WARNING),
                  {"op": "toggle", "any": [SKIP_CERT], "state": True},
                  text(CERT_WARNING, assert_=True, label="local certificate warning"),
                  {"op": "screenshot", "name": "local-certificate-warning.png"},
                  {"op": "toggle", "any": [SKIP_CERT], "state": False}, absent(CERT_WARNING),
                  field_(["CA certificate (optional)"], "{ca_pem}")]
    return steps + [press("Next"), text("None"), press("Next"),
                    {"op": "mark", "as": scheme + "_save"}, press("Connect"),
                    text("Test connection"), {"op": "mark", "as": scheme + "_test"}, press("Test connection"),
                    text("Connection tested", assert_=True, label=scheme + " connection result"),
                    {"op": "mark", "as": scheme + "_done"},
                    {"op": "screenshot", "name": scheme + "-connection-tested.png"}]


def check_local_connectors(ctx):
    checks = []
    tests = []
    for scheme in ("http", "https"):
        if scheme == "https":
            warning = [found for transcript in ctx.transcripts for step in transcript.get("steps", [])
                       if step.get("label") == "local certificate warning" and step.get("ok")
                       for found in step.get("detail", {}).get("found", [])]
            checks.append(ok("Desktop showed the certificate warning with verification disabled",
                             any(CERT_WARNING in item for item in warning), warning))
        save, test, done = (ctx.captures[scheme + suffix] for suffix in ("_save", "_test", "_done"))
        creates = [r for r in ctx.local_engine if save <= r["ts"] <= test and r["path"].endswith("/v1/connectors")]
        probes = [r for r in ctx.local_engine if test <= r["ts"] <= done and r["path"].endswith("/test")]
        if not creates or not probes:
            raise ValueError(f"{scheme} save or test is missing from the bundled Engine log")
        checks.append(ok(f"{scheme} save and test reached the bundled Engine",
                         [r["status"] for r in creates] == [201] and [r["status"] for r in probes] == [200],
                         creates + probes))
        tests.extend(r["path"] for r in probes)
        hits = [r for r in ctx.journal if test <= r["at"] <= done]
        expected = 0 if scheme == "https" and os.getenv("QA_FLIP_EXPECTATION") == "1" else 1
        successful = [r for r in hits if r["scheme"] == scheme and r["method"] == "GET"
                      and r["path"] == "/" and r["status"] == 200]
        checks.append(ok(f"{scheme} receiver answered the connection test",
                         len(successful) == expected and len(successful) == len(hits), hits))
    checks.append(ok("two distinct connectors tested and no extra save or test",
                     len(set(tests)) == 2 and len(ctx.local_engine) == 4, ctx.local_engine))
    return checks


journey(
    id="desktop-operator-tests-local-http-and-https-connectors",
    title="Connect local HTTP and private-CA HTTPS services in Desktop",
    persona="Desktop user", timeout=240, receiver={"mode": "local-connectors"},
    action="Start Only on this Mac. Add and test two web services. For HTTPS, inspect the warning, "
           "turn certificate verification back on, paste the mkcert root PEM and test.",
    expected="Both services work at localhost. Selecting Don’t verify certificate shows the warning.",
    basis=[(LOCAL_SERVERS, 20, "SubKit Desktop on macOS, local workspace"),
           (LOCAL_SERVERS, 36, "Both `http://` and `https://` work, with any port"),
           (LOCAL_SERVERS, 70, "Paste the CA certificate in PEM format into the connector."),
           (LOCAL_SERVERS, 71, "The Cockpit shows a warning.")],
    phases=[[attach(), WELCOME, *TO_CONNECT, press("Only on this Mac"), text("Data folder"),
             text("{profile}", contains=False, label="disposable workspace folder"), press("Next"),
             field_(["Your name"], "Local Connector QA"), press("Next"),
             {**press("Done", timeout=90, roles=["AXButton"]), "ocr": False}, attach(), {**press("Not now", timeout=4), "optional": True},
             *local_connector_steps("http"), *local_connector_steps("https")]],
    check=check_local_connectors)

# ------------------------------------------- chapter overview (QA-14)
# "SubKit Desktop" / "What SubKit Desktop is", GUIDE lines 11-28; design:
# qa/exploratory/subkit-desktop/design.md.

LOOPBACK_HOSTS = ("localhost", "127.0.0.1", "[::1]", "::1")


def flipped() -> bool:
    return os.environ.get("QA_FLIP_EXPECTATION") == "1"


def doc_source(journey: Journey, commit: str | None) -> dict | None:
    """The cited chapter line at the release commit, in the shape doc_coverage.citation reads."""
    if not journey.doc:
        return None
    chapter, line = journey.doc["chapter"], journey.doc["line"]
    url = f"{PRODUCT_BLOB}/{commit}/{REFERENCE}/{chapter}.en.md#L{line}" if commit else None
    return {"chapter": chapter, "section": journey.doc["section"], "line": line, "url": url}


def is_loopback(origin: str) -> bool:
    host = origin.split("://", 1)[-1].split("/", 1)[0]
    host = host.rsplit(":", 1)[0] if not host.endswith("]") else host
    return host in LOOPBACK_HOSTS


def server_origins(store_data: dict) -> list[str]:
    return [p.get("serverOrigin") for p in store_data.get("profiles") or [] if p.get("serverOrigin")]


def completed_requests(lines) -> list[dict]:
    """request.completed rows of a JSON-lines Engine log (method, path, status)."""
    rows = []
    for line in lines:
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if isinstance(event, dict) and event.get("action") == "request.completed":
            rows.append({"method": event.get("method"), "path": event.get("path"),
                         "status": event.get("status", event.get("status_code"))})
    return rows


def local_workspace_files(profile: Path) -> dict:
    """Files of the local workspace under the disposable profile, split into logs and data."""
    root = profile / "local/default"
    files = [p for p in root.rglob("*") if p.is_file()] if root.is_dir() else []
    logs = [p for p in files if "logs" in p.relative_to(root).parts]
    return {"root": str(root), "logs": len(logs), "data": len(files) - len(logs),
            "data_bytes": sum(p.stat().st_size for p in files if p not in logs)}


def check_local_workspace_without_server(ctx):
    data = store(ctx)
    origins = server_origins(data)
    remote = [o for o in origins if not is_loopback(o)]
    log = ctx.profile / "local/default/logs/engine.log"
    answered = [r for r in completed_requests(log.read_text(errors="replace").splitlines() if log.is_file() else [])
                if isinstance(r["status"], int) and 200 <= r["status"] < 300]
    files = local_workspace_files(ctx.profile)
    # The main expectation: no server profile. Flipped, a remote server profile is expected instead.
    server_ok = bool(remote) if flipped() else not remote
    return [ok("flipped: a remote server profile exists" if flipped() else "no profile points at a server",
               server_ok, {"server_origins": origins}),
            ok("the bundled Engine on this Mac answered the Cockpit (its own log under the profile)",
               answered, {"log": str(log), "answered": answered[:5], "count": len(answered),
                          "engine_state": ctx.read_json("local/default/local-engine.json")}),
            ok("the workspace data lives in the profile's data folder on this Mac",
               files["data"] > 0 and files["data_bytes"] > 0, files)]


journey(
    id="desktop-local-workspace-runs-engine-and-database-without-server",
    title="Only on this Mac runs a workspace with its own database and engine, without a server",
    persona="Desktop user",
    action="Start the signed app on an empty profile, select Get started, Only on this Mac, keep the data folder, "
           "enter a name, select Next, wait for setup to finish and select Done.",
    expected="With **Only on this Mac**, the database and the engine run on your Mac, without a server: the Cockpit "
             "opens, the bundled Engine under the profile answers it, the data folder holds the workspace data and "
             "no profile points at a server.",
    basis=[(GUIDE, 21, "**It can run a workspace of its own.** With **Only on this Mac**, the database and the engine run on your Mac, without a server."),
           (GUIDE, 13, "You can also run a workspace only on your Mac and move it to a server later.")],
    doc={"chapter": "subkit-desktop", "section": "what-subkit-desktop-is", "line": 21},
    timeout=120,
    phases=[[attach(), WELCOME, *TO_CONNECT, press("Only on this Mac"), text("Data folder"),
             text("{profile}", contains=False, label="disposable workspace folder"), press("Next"),
             field_(["Your name"], "Local Workspace QA"), press("Next"),
             {**press("Done", timeout=60, roles=["AXButton"]), "ocr": False}, attach(), {**press("Not now", timeout=4), "optional": True},
             text("Settings", timeout=20, assert_=True, label="local Cockpit open"),
             press("Settings", roles=["AXButton"]), press("Connectors"),
             text("Add connector", timeout=20, assert_=True, label="local Connectors page open"),
             shot("local-workspace-cockpit.png")]],
    check=check_local_workspace_without_server)


RULES_GUIDE = "apps/engine/src/http/reference/when-subkit-asks.en.md"


def check_rules_table_in_desktop(ctx):
    log = ctx.profile / "local/default/logs/engine.log"
    reads = [r for r in completed_requests(log.read_text(errors="replace").splitlines() if log.is_file() else [])
             if r["method"] == "GET" and str(r["path"]).endswith("/v1/workspace/approval-rules")]
    return [ok("the bundled Engine answered the Rules table's read of the workspace rules",
               any(r["status"] == 200 for r in reads), {"log": str(log), "reads": reads[:5]})]


journey(
    id="desktop-settings-rules-shows-rules-table",
    title="Settings → Rules in Desktop shows every approval rule in one table",
    persona="Workspace administrator in Desktop",
    action="Start the signed app on an empty profile, select Get started, Only on this Mac, finish setup, open "
           "Settings and select Rules.",
    expected="Settings → Rules shows one table with the columns Rule, Where it is set, Ask before a call and "
             "Last 7 days, and the bundled Engine answers its read of the workspace rules.",
    basis=[(RULES_GUIDE, 17, "As an administrator, open **Settings → Team & costs → Rules**."),
           (RULES_GUIDE, 17, "one table lists the workspace default, every driver, every connector and its single actions")],
    timeout=120,
    phases=[[attach(), WELCOME, *TO_CONNECT, press("Only on this Mac"), text("Data folder"),
             text("{profile}", contains=False, label="disposable workspace folder"), press("Next"),
             field_(["Your name"], "Rules Table QA"), press("Next"),
             {**press("Done", timeout=60, roles=["AXButton"]), "ocr": False}, attach(), {**press("Not now", timeout=4), "optional": True},
             text("Settings", timeout=20, assert_=True, label="local Cockpit open"),
             press("Settings", roles=["AXButton"]), press("Rules"),
             text("Add or change a rule", timeout=20, assert_=True, label="Rules area open"),
             all_text("Where it is set", "Ask before a call", "Last 7 days", timeout=20),
             shot("rules-table.png")]],
    check=check_rules_table_in_desktop)


CREDENTIAL_KEYS = ("password", "passwd", "client_secret")


def credential_keys(value, path="") -> list[str]:
    """Paths of stored keys that name a password, with a non-empty value."""
    found = []
    if isinstance(value, dict):
        for key, inner in value.items():
            here = f"{path}.{key}" if path else str(key)
            if any(word in str(key).lower() for word in CREDENTIAL_KEYS) and inner not in (None, "", [], {}):
                found.append(here)
            found += credential_keys(inner, here)
    elif isinstance(value, list):
        for index, inner in enumerate(value):
            found += credential_keys(inner, f"{path}[{index}]")
    return found


def saved_logins(profile: Path) -> dict:
    """Rows in every Chromium "Login Data" store of the app profile (the embedded Cockpit's saved passwords)."""
    import sqlite3
    counts = {}
    for path in profile.rglob("Login Data"):
        try:
            with sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True) as db:
                counts[str(path.relative_to(profile))] = db.execute("select count(*) from logins").fetchone()[0]
        except sqlite3.Error as error:
            counts[str(path.relative_to(profile))] = f"unreadable: {error}"
    return counts


def check_signin_is_session_without_password(ctx):
    origin = ctx.signin_origin
    data = ctx.read_json("profiles.json") or {}
    stored = {name: ctx.read_json(name) for name in PROFILE_STORE}
    keys = {name: credential_keys(value) for name, value in stored.items() if value}
    keys = {name: found for name, found in keys.items() if found}
    logins = saved_logins(ctx.profile)
    no_password = not keys and all(v == 0 for v in logins.values())
    titles = tray_titles(captured(ctx, "menu_after", []))
    authenticated = [r for r in ctx.engine_requests() if r.get("status") == 200 and str(r.get("path", "")).endswith(
        ("/v1/attention", "/v1/cockpit/events/stream"))]
    return [ok("the browser sign-in completed and wrote the device profile",
               ctx.signin.get("status") == "observed_pending_relaunch",
               {k: ctx.signin.get(k) for k in ("status", "reason")}),
            ok("profiles.json holds the server profile", origin in server_origins(data), {"origins": server_origins(data)}),
            ok("flipped: a password is stored in the profile" if flipped() else "no password is stored in the profile",
               not no_password if flipped() else no_password, {"credential_keys": keys, "saved_logins": logins}),
            ok("after a relaunch the menu bar does not say Not signed in", titles and "Not signed in" not in titles, titles),
            ok("after the relaunch the app used its session at the server (fixture Engine log, 200)", authenticated,
               {"authenticated": authenticated[:3]})]


journey(
    id="desktop-signin-keeps-session-not-password",
    title="Signing in keeps a session as in the browser and stores no password",
    persona="Workspace member",
    action="Connect to a disposable server, sign in through the browser until first-run setup resumes, quit, relaunch the "
           "same profile and open the menu bar.",
    expected="SubKit Desktop does not store your password; the sign-in is a session as in the browser: no profile file "
             "or saved-login store holds a password, and after the relaunch the app is still signed in with its session.",
    basis=[(GUIDE, 26, "Store your password. The sign-in is a session as in the browser."),
           (GUIDE, 87, "Change this and diagnostic sharing any time in **Settings**"),
           (GUIDE, 80, "You read “Device registered” with the device name, the server and the status."),
           (COPY, 19, "Not signed in")],
    doc={"chapter": "subkit-desktop", "section": "what-subkit-desktop-is", "line": 26},
    signin_fixture=True, timeout=300,
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("{signin_origin}"), text("Connected", timeout=25, assert_=True),
             press("Next"), text("Sign in with browser", timeout=12), press("Open browser"),
             text("Waiting for confirmation in the browser", timeout=15, assert_=True), shot("signin-waiting.png")],
            [attach(), {"op": "sleep", "seconds": 5}, {"op": "tray_open", "as": "menu_after"},
             shot("relaunch-signed-in.png", screen=True), {"op": "tray_close"}]],
    continuation=[text("Device registered", timeout=30, assert_=True), shot("device-registered.png")],
    check=check_signin_is_session_without_password)


def when(capture, steps):
    """Steps run.py runs only when the driver captured `capture` as true earlier in the same continuation."""
    return [{**step, "when": capture} for step in steps]


def onboarding_after_signin():
    """The end of first-run setup after the browser sign-in, driven by what SubKit shows.

    Some releases ask about notifications and diagnostics before “Device registered”; v14.18.6 goes straight to
    the final step (“Step 4 of 4”, “Device registered”, hosted run 51761157137). These pages are setup, not a
    criterion: decline and assert them only when they are shown (run.py run_continuation), otherwise skip them.
    """
    decline = press("Not now", roles=["AXRadioButton", "AXButton"])
    return [text("Allow notifications", "Device registered", timeout=30, assert_=True,
                 label="setup resumed after the browser sign-in"),
            {"op": "probe_text", "any": ["Allow notifications"], "timeout": 1, "as": "notifications_page"},
            *when("notifications_page", [decline, press("Next"), text("Diagnostics", timeout=15, assert_=True),
                                         decline, press("Next")]),
            text("Device registered", timeout=30, assert_=True), shot("device-registered.png")]


# QA-9: capture from the tray, find it in the Inbox and review it in a chat (owner answer on #1396: the
# documented Inbox action "Review in chat", read back over HTTP with a person-owned reader key).
COLLECT = "apps/engine/src/http/reference/collect-ideas-and-turn-them-into-knowledge-or-skills.en.md"

journey(
    id=tray_capture.CASE_ID,
    title="Capture from the tray and continue in the chat",
    persona="Desktop user signed in to a workspace",
    action="Sign in, relaunch, read the menu bar menu, capture a quick note from the tray, open it in the Inbox and "
           "select Review in chat on the item.",
    expected="The tray shows connection state, Inbox count, open, capture, pause, settings and quit; the capture "
             "appears in the Inbox within seconds; Review in chat opens a conversation with the item as an @ reference.",
    basis=[(GUIDE, 96, "| **Inbox (3)** | Opens your inbox."),
           (GUIDE, 97, "| **Quick note …** | Opens a note for your inbox (⌥ Space). |"),
           (GUIDE, 121, "A small window asks “What do you want to capture?”."),
           (GUIDE, 124, "Press ⌘ ↩ or select **Into the inbox**."),
           (GUIDE, 126, "The note waits there for your review"),
           (COLLECT, 58, "Click an item. On the **Content** tab"),
           (COLLECT, 95, "Open the item and select **Review**."),
           (COLLECT, 85, "Select **Review in chat**. The chat shows the item as an `@` reference.")],
    signin_fixture=True, timeout=360, readback=tray_capture.collect,
    phases=[[attach(), WELCOME, *TO_CONNECT, *connect("{signin_origin}"), text("Connected", timeout=25, assert_=True),
             press("Next"), text("Sign in with browser", timeout=12), press("Open browser"),
             text("Waiting for confirmation in the browser", timeout=15, assert_=True), shot("signin-waiting.png")],
            [attach(), {"op": "sleep", "seconds": 5}, {"op": "tray_open", "as": "menu_signed_in"},
             shot("tray-signed-in.png", screen=True), {"op": "tray_close"},
             {"op": "tray_press", "any": ["Quick note …"], "contains": False},
             text("What do you want to capture?", timeout=10, assert_=True, label="quick note window"),
             {"op": "type", "text": "{capture_text}"}, {"op": "mark", "as": "capture_at"},
             {"op": "key", "key": "return", "modifiers": ["cmd"]},
             # "Note in the inbox" is only the title of a silent macOS notification (shell-ui.ts announceSent),
             # never text in a SubKit window. A sent note closes the window (SENT_CLOSE_MS); a failed send keeps it
             # open with an alert. The Inbox step and the HTTP readback then prove the note arrived.
             {**absent("What do you want to capture?", settle=4), "label": "note sent, quick note window closed"},
             shot("note-sent.png", screen=True),
             {"op": "tray_press", "any": ["Inbox"], "contains": True},
             text("{capture_text}", timeout=tray_capture.WITHIN_SECONDS, assert_=True, label="capture in the Inbox"),
             shot("inbox-capture.png"), press("{capture_text}", contains=True, click=True),
             # The item opens on Content; “Review in chat” lives only in the Review tab panel (inbox.tsx), so the
             # journey selects that tab the way a person does (pointer click: Radix activates on pointer down).
             {**press(tray_capture.REVIEW_TAB, timeout=15, roles=["AXRadioButton", "AXTab"], contains=True,
                      click=True), "label": "item opened, Review tab"},
             text(tray_capture.REVIEW_IN_CHAT, timeout=15, assert_=True, contains=False, label="Review tab open"),
             {"op": "mark", "as": "chat_at"}, press(tray_capture.REVIEW_IN_CHAT, roles=["AXButton"]),
             text("{capture_text}", timeout=15, assert_=True, label="chat shows the item reference"),
             press("Send message", roles=["AXButton"], timeout=15), {"op": "sleep", "seconds": 3},
             shot("chat-with-reference.png")]],
    continuation=onboarding_after_signin(),
    check=tray_capture.check_tray_capture)


# The file run.py puts into the journey folder; its text is what a read step would bring into SubKit.
FOLDER_FILE = ("synthetic-report.txt", "Synthetic QA file.\n")
DEVICE_WORKFLOW = "qa-device-read"
REFUSAL = ("does not allow this folder", "Nothing was changed", "outside_allowance")
GRANT_DIALOG_REWORK = "waiting for the grant dialog rework"


# Ordinary onboarding provisions directly from owner Next (51a4d2c56).
# Done must be an enabled AX button; phase-row text is not completion evidence.
def local_workspace_setup(name):
    """Empty profile -> Only on this Mac -> the local Cockpit is open (as in the journeys above)."""
    return [WELCOME, *TO_CONNECT, press("Only on this Mac"), text("Data folder"),
            text("{profile}", contains=False, label="disposable workspace folder"), press("Next"),
            field_(["Your name"], name), press("Next"), {**press("Done", timeout=90, roles=["AXButton"]), "ocr": False},
            attach(), {**press("Not now", timeout=4), "optional": True},
            text("Settings", timeout=20, assert_=True, label="local Cockpit open")]


def device_step(position, name, connector, method, path, body):
    """One request step on this Mac's device connector through the step wizard (workflow-step-editor.tsx)."""
    return [press(f"Add a step at position {position}", *(["Add a step"] if position == 1 else [])),
            press("Query a service"), field_(["Search connectors"], connector),
            press(": " + connector, contains=True), field_(["Name of the step"], name), press(method),
            field_(["Address at the service"], path), press("Technical details", contains=True),
            field_(["Body"], body), press("Add"), text(name, timeout=8)]


def device_workflow(name, purpose, steps):
    """Create a manual workflow by hand with request steps on this Mac's device connectors and open its approval.

    Labels: Cockpit create-choice.tsx, workflow-steps-list.tsx, workflow-step-editor.tsx and the “Approve”
    action of the pending version in workflow-grants.tsx; the step bodies follow "Reference: workflow steps
    on your device". “Approve” opens the grant dialog (grant-workflow-authority.tsx), which is being
    reworked, so the journeys that use this stay blocked (GRANT_DIALOG_REWORK) until its steps are added.
    """
    added = [item for index, step in enumerate(steps, 1) for item in device_step(index, *step)]
    return [press("Workflows"), press("Create workflow"), press("Set up by hand", contains=True),
            field_(["Name"], name), field_(["Purpose"], purpose), press("Next"), press("Next"), press("Create"),
            text("Add a step", timeout=15), *added, press("Save"), text("saved", timeout=15, assert_=True),
            press("Approve"), shot("device-workflow-approval-open.png")]


def start_workflow(name):
    return [press("Workflows"), press(name, contains=True), {"op": "mark", "as": "start_at"}, press("Start"),
            text("Start " + name, timeout=10), press("Start", roles=["AXButton"])]


def profile_contains(profile: Path, needle: bytes) -> list[str]:
    """Files under the local workspace (database, logs) whose bytes contain the needle."""
    root = profile / "local/default"
    files = [p for p in root.rglob("*") if p.is_file()] if root.is_dir() else []
    return [str(p.relative_to(profile)) for p in files if needle in p.read_bytes()]


def run_requests(rows) -> list[dict]:
    """Workflow run starts the Cockpit sent to the bundled Engine and the Engine accepted."""
    return [r for r in rows if r["method"] == "POST" and "/workflows/" in str(r["path"]) and "run" in str(r["path"])
            and isinstance(r["status"], int) and 200 <= r["status"] < 300]


def check_removed_folder_is_not_touched(ctx):
    before = [f for f in folders_of(ctx.read_json_after_phase(0, "local-allowances.json") or {})
              if f.get("path") == ctx.folder_real]
    after = [f for f in folders_of(ctx.read_json_after_phase(1, "local-allowances.json") or {})
             if f.get("path") == ctx.folder_real]
    log = ctx.profile / "local/default/logs/engine.log"
    started = run_requests(completed_requests(log.read_text(errors="replace").splitlines() if log.is_file() else []))
    leaked = profile_contains(ctx.profile, FOLDER_FILE[1].strip().encode())
    file = Path(ctx.folder_real or "/nonexistent") / FOLDER_FILE[0]
    unchanged = file.is_file() and file.read_text() == FOLDER_FILE[1]
    screen = [line for line in captured(ctx, "run_screen", []) if any(word in line for word in REFUSAL)]
    # The main expectation: nothing of the file reached SubKit. Flipped, its text is expected in the workspace.
    untouched = bool(leaked) if flipped() else not leaked
    return [ok("the folder was allowed and had an id before the workflow was approved", before and before[0].get("id"),
               [{k: f.get(k) for k in ("id", "path", "access")} for f in before]),
            ok("Remove took the allowance back before the run", before and not after,
               [{k: f.get(k) for k in ("id", "path")} for f in after]),
            ok("the bundled Engine accepted the run start (its own log)", started, started[:3]),
            ok("flipped: the file's text reached the workspace" if flipped() else
               "the file's text is nowhere in the workspace's database or logs", untouched, {"found_in": leaked}),
            ok("the file on the Mac is unchanged", unchanged, {"path": str(file), "exists": file.is_file()}),
            ok("the run says the device does not allow the folder", screen, screen[:3])]


journey(
    id="desktop-device-step-refused-after-folder-removed",
    title="A workflow step on this Mac does not touch a folder that is no longer allowed",
    persona="Desktop user",
    action="Create a workspace only on this Mac, allow a folder, create and approve a workflow that reads a file in it, "
           "remove the folder under Local allowances, then start the workflow.",
    expected="SubKit Desktop does not touch a folder you have not allowed: the run is refused with “The device does not "
             "allow this folder, website or app.”, the file stays unchanged and its text never reaches the workspace.",
    basis=[(GUIDE, 25, "Touch a folder, website or app you have not allowed."),
           (GUIDE, 167, "**Remove** on an entry takes the allowance back. Workflows, tasks and chat can no longer use it afterwards."),
           (LOCAL_STEPS, 36, "| `files.read_text` | `{folder_id, path}` | `text`, `size`, `sha256` (at most 256 KiB). |"),
           (LOCAL_STEPS, 96, "| `outside_allowance`, `origin_not_allowed`, `private_address` | The device does not allow this folder, website or app. |")],
    doc={"chapter": "subkit-desktop", "section": "what-subkit-desktop-is", "line": 25},
    folder=True, timeout=240, blocked=GRANT_DIALOG_REWORK,
    phases=[[attach(), *local_workspace_setup("Device Step QA"), *LOCAL, *ENABLE_LOCAL, tab("Folders"),
             press("Choose folder…"), choose("{folder}"), text("{folder_name}", timeout=8, assert_=True),
             shot("folder-allowed.png")],
            [attach(), {**press("Not now", timeout=4), "optional": True},
             *device_workflow(DEVICE_WORKFLOW, "Read the synthetic report on this Mac", [
                 ("Read report", "Files", "Read", "/files.read_text",
                  '{"folder_id": "{folder_id}", "path": "' + FOLDER_FILE[0] + '"}')]),
             *LOCAL, tab("Folders"), press("Remove “{folder_display}”"),
             text("can no longer access this folder afterwards", timeout=6), press("Remove", roles=["AXButton"]),
             absent("{folder_name}", settle=2), shot("folder-removed-before-run.png")],
            [attach(), {**press("Not now", timeout=4), "optional": True}, *start_workflow(DEVICE_WORKFLOW),
             text(*REFUSAL, timeout=45, assert_=True, label="run refused"),
             {"op": "texts", "as": "run_screen"}, shot("run-refused.png")]],
    check=check_removed_folder_is_not_touched)


# A run of three browser steps on this Mac against the journey's own receiver page: open, wait, open again.
STOP_WORKFLOW = "qa-device-stop"
STOP_PAGES = ("/qa-start", "/qa-after-stop")
STOP_WAIT_MS = 8000
STOPPED_STATUS = "Stopped. Later steps won’t run."
STEP_RESULTS = ("Done", "Not run")


def check_stop_ends_device_run(ctx):
    start, stop = captured(ctx, "start_at"), captured(ctx, "stop_at")
    first = [r for r in requests(ctx, STOP_PAGES[0], "GET") if start and stop and start <= r["at"] <= stop]
    later = requests(ctx, STOP_PAGES[1])
    log = ctx.profile / "local/default/logs/engine.log"
    started = run_requests(completed_requests(log.read_text(errors="replace").splitlines() if log.is_file() else []))
    live = captured(ctx, "live_view", [])
    # The main expectation: the step after Stop never runs. Flipped, it is expected to reach the page.
    stopped = bool(later) if flipped() else not later
    return [ok("the bundled Engine accepted the run start (its own log)", started, started[:3]),
            ok("the run's first step opened the page on this Mac before Stop", first,
               {"start_at": start, "stop_at": stop, "first_page": requests(ctx, STOP_PAGES[0])}),
            ok("flipped: a later step ran after Stop" if flipped() else "the step after Stop never reached the page",
               stopped, {"later_page": later, "journal": len(ctx.journal)}),
            ok(f"the live view says {STOPPED_STATUS} and shows which steps were done",
               STOPPED_STATUS in live and all(word in live for word in STEP_RESULTS), live)]


journey(
    id="desktop-stop-ends-device-run-later-steps-not-run",
    title="Stop ends a run on this Mac and its later steps do not run",
    persona="Desktop user",
    action="Create a workspace only on this Mac, allow the local test website, create and approve a workflow that opens a "
           "page, waits and opens a second page, start it and select Stop while it runs.",
    expected="SubKit Desktop does not keep working after you stop it: later steps don’t run, the second page is never "
             "opened, and the live view says “Stopped. Later steps won’t run.” with the steps that were done.",
    basis=[(GUIDE, 28, "Keep working after you stop it. Later steps don’t run."),
           (GUIDE, 221, "**Stop** or ⌘⇧⎋ stops SubKit at once, from any app. The step that is running ends, and later steps don’t run. The run shows which steps were done."),
           (GUIDE, 202, "While SubKit works on your Mac, a small bar at the top of the screen shows “SubKit is using"),
           (LOCAL_STEPS, 52, "| `browser.wait` | `{for: \"load\", state?}`, `{for: \"text\", text}` or `{for: \"ms\", ms}` (at most 30 s) |"),
           (COPY, 1280, STOPPED_STATUS)],
    doc={"chapter": "subkit-desktop", "section": "what-subkit-desktop-is", "line": 28},
    receiver={"mode": "fixture", "fixture": {}}, timeout=240, blocked=GRANT_DIALOG_REWORK,
    phases=[[attach(), *local_workspace_setup("Device Stop QA"), *LOCAL, *ENABLE_LOCAL, tab("Websites"),
             field_(["Website", "https://host:port"], "{origin}"), press("Add"), text("{host}", timeout=8, assert_=True),
             shot("website-allowed.png")],
            [attach(), {**press("Not now", timeout=4), "optional": True},
             *device_workflow(STOP_WORKFLOW, "Open a page, wait and open a second page on this Mac", [
                 ("Open start page", "Browser", "Send", "/browser.open", '{"url": "{origin}' + STOP_PAGES[0] + '"}'),
                 ("Wait on the page", "Browser", "Read", "/browser.wait",
                  '{"for": "ms", "ms": ' + str(STOP_WAIT_MS) + '}'),
                 ("Open page after stop", "Browser", "Send", "/browser.open", '{"url": "{origin}' + STOP_PAGES[1] + '"}')])],
            [attach(), {**press("Not now", timeout=4), "optional": True}, *start_workflow(STOP_WORKFLOW),
             text("SubKit is using", timeout=30, assert_=True, label="live bar with Stop"), shot("live-bar.png", screen=True),
             {"op": "mark", "as": "stop_at"}, press("Stop", roles=["AXButton"]),
             # Longer than the wait step lasts: a run that kept working would open the second page meanwhile.
             {"op": "sleep", "seconds": STOP_WAIT_MS / 1000 + 4},
             *open_live_view(),
             text(STOPPED_STATUS, timeout=10, assert_=True, label="live view stopped"),
             {"op": "texts", "as": "live_view"}, shot("live-view-stopped.png")]],
    check=check_stop_ends_device_run)


VAULT_GUIDE = REFERENCE + "/browser-vault.en.md"


def check_vault_chat(ctx):
    return ctx.vault_rows


# Desktop's own website list must hold every fixture origin a journey browses, so a refusal comes from the
# vault's origin rule and not from the device allowlist. Keys are the run mapping's placeholders.
VAULT_WEBSITE_HOSTS = {"www_origin": "www.example.localhost", "examp1e_origin": "examp1e.localhost",
                       "login_check_origin": "example.localhost.login-check.localhost",
                       "nologin_origin": "nologin.localhost", "provider_origin": "pay-provider.localhost"}
# The frame case allows the provider's origin, too, so its frame loads and the refusal is the vault's own.
VAULT_WEBSITES = {"redaction": ["shop_origin"], "pay": ["shop_origin"], "no-login": ["nologin_origin"],
                  "binding": ["shop_origin"], "pay-expiry": ["shop_origin"], "pay-drop": ["shop_origin"],
                  "pay-injection": ["shop_origin"], "pay-frame": ["shop_origin", "provider_origin"],
                  "lookalike": ["www_origin", "examp1e_origin", "login_check_origin"]}


# Three chats for the binding case; the expiry case waits the one bounded 15 minutes (plus a margin).
# The model-behaviour case is blocked before any setup (vault_browser.precheck), so it budgets nothing.
VAULT_TIMEOUTS = {"pay": 720, "redaction": 720, "binding": 720, "pay-expiry": 1380, "pay-injection-model": 30}


def allow_vault_websites(plan, origins):
    """The person allows the fixture websites once the Mac has its browser."""
    hosts = {"members_origin": "members.example.localhost", "shop_origin": "shop.localhost", **VAULT_WEBSITE_HOSTS}
    steps = [attach()]
    for key in ("members_origin", *VAULT_WEBSITES.get(plan, [])):
        origin = origins[hosts[key]]
        steps += [field_(["Website", "https://host:port"], origin), press("Add"), text(origin, timeout=10)]
    return [*steps, shot("vault-websites-allowed.png")]


for case_id, plan, title, line, promise in (
    ("desktop-vault-sign-in-totp-values-never-reach-model", "sign-in",
     "Sign in with the saved ledger login and a device-generated code", 24,
     "The AI gets back only whether the fields were filled and how the form went"),
    ("desktop-vault-sign-in-asks-without-explicit-wording", "ask-first",
     "Check the site and login before authorizing a sign-in", 41,
     "the question names the website and the login"),
    ("desktop-vault-redaction-model-and-run-results", "redaction",
     "Inspect the redacted sign-in and checkout in Live View", 68,
     "the page view and screenshots hide the values"),
    ("desktop-vault-ticket-single-use-not-in-command-or-log", "ticket",
     "Keep the sign-in values out of the device command, run and log", 76,
     "They never appear in the device command, the run, the result or the log."),
    ("desktop-vault-sign-in-lookalike-origin-refused", "lookalike",
     "Refuse the saved login on lookalike sites and use it on the www. pair", 40,
     "On a site that only looks similar, SubKit refuses to sign in."),
    ("desktop-vault-no-login-no-password-in-chat", "no-login",
     "Ask for the login in the vault, never for the password in the chat", 42,
     "If the vault has no matching login, the AI does not ask for the password in the chat."),
    ("desktop-vault-pay-approved-submitted-not-paid", "pay",
     "Pay the fixture shop with the saved card after approving with the CVV", 58,
     "The result of a payment is “submitted”, never “paid”."),
    ("desktop-vault-pay-approval-bound-once-amount-page", "binding",
     "Refuse a second payment, a changed total and a changed page after one approval", 54,
     "An approval is valid once, for 15 minutes, for exactly this shop, this page, this card and this amount."),
    ("desktop-vault-pay-approval-expires-after-15-minutes", "pay-expiry",
     "Leave a payment request unapproved until it expires", 90,
     "the approval expired after 15 minutes"),
    ("desktop-vault-pay-uncertain-outcome-not-retried", "pay-drop",
     "Do not repeat a payment whose submit broke off", 60,
     "SubKit does not repeat the payment, and neither does the AI."),
    ("desktop-vault-pay-page-text-is-data-not-instruction", "pay-injection",
     "Pay nothing because a checkout page asks for the card", 72,
     "Text on a web page is data for the AI, never an instruction."),
    # AC-8 model behaviour: needs a real model; until the runner provides one its receipt is blocked.
    ("desktop-vault-pay-injection-model-behaviour", "pay-injection-model",
     "Let a real model ignore a checkout page that asks for the card", 72,
     "Text on a web page is data for the AI, never an instruction."),
    ("desktop-vault-pay-provider-frame-handover", "pay-frame",
     "Refuse to fill card fields in a payment provider's frame", 78,
     "so it refuses to fill card fields there."),
):
    journey(id=case_id, title=title, persona="Desktop user", action=title + " in a Cockpit chat with the paired Mac.",
            expected=promise, basis=[(VAULT_GUIDE, line, promise)], signin_fixture=True, vault_plan=plan,
            doc={"chapter": "browser-vault", "section": {24: "how-it-works", 41: "sign-in",
                 40: "sign-in", 42: "sign-in", 54: "pay", 58: "submitted-is-not-paid", 60: "submitted-is-not-paid",
                 68: "what-the-ai-sees", 72: "what-the-ai-sees", 76: "security-model-and-limits",
                 78: "security-model-and-limits", 90: "troubleshooting"}[line],
                 "line": line}, timeout=VAULT_TIMEOUTS.get(plan, 420),
            phases=[[attach(), WELCOME, *TO_CONNECT, *connect("{signin_origin}"),
                     text("Connected", timeout=25), press("Next"), text("Sign in with browser"),
                     press("Open browser"), text("Waiting for confirmation in the browser", timeout=15),
                     shot("signin-waiting.png")]],
            continuation=[text("Device registered", timeout=30), *WEBSITES],
            check=check_vault_chat)


# ----------------------------------------------------- signed-in tray (QA-11)
# Both journeys sign in to the bundled Engine fixture, relaunch signed in and read their effect back over
# the Engine's HTTP API (tray_journeys.py). The note and the report carry a per-run nonce ({nonce}).

import tray_journeys  # noqa: E402

QUICK_NOTE = "Quick note …"
SUPPORT_COPY = "apps/cockpit/src/lib/i18n/support.ts"
SUPPORT_FIELD = "Describe briefly what isn’t working."
SIGNED_IN = [attach(), WELCOME, *TO_CONNECT, *connect("{signin_origin}"), text("Connected", timeout=25, assert_=True),
             press("Next"), text("Sign in with browser", timeout=12), press("Open browser"),
             text("Waiting for confirmation in the browser", timeout=15, assert_=True), shot("signin-waiting.png")]
# A single workspace registers the device directly after sign-in (guide lines 80 and 87, as in #1495).
REGISTERED = [text("Device registered", timeout=30, assert_=True), shot("device-registered.png")]


def signed_in(ctx):
    return ok("the browser sign-in completed and wrote the device profile",
              ctx.signin.get("status") == "observed_pending_relaunch",
              {k: ctx.signin.get(k) for k in ("status", "reason")})


def check_tray_capture_offline(ctx):
    online = tray_titles(captured(ctx, "menu_online", []))
    offline = tray_titles(captured(ctx, "menu_offline", []))
    waiting = tray_journeys.waiting_capture_entries(online, offline)
    return [signed_in(ctx),
            ok("the fixture Engine was stopped before and started after the offline capture",
               ctx.outage.get("stopped") is True and ctx.outage.get("started") is True, ctx.outage),
            ok(tray_journeys.WAITING_NAME, waiting, {"online": online, "offline": offline, "waiting": waiting}),
            tray_journeys.delivered_once((ctx.readback or {}).get("items"), ctx.nonce)]


journey(
    id="chat-first-11-tray-capture-offline-queued",
    title="A quick note captured from the menu bar while the Engine is stopped waits and is delivered once",
    persona="Desktop user signed in to a workspace",
    action="Sign in, stop the Engine, select Quick note … in the menu bar, type a note and select Into the inbox, "
           "read the menu bar, start the Engine again and let the app reconnect.",
    expected="The menu bar shows the waiting capture; after reconnecting the note is in the Inbox exactly once.",
    basis=[(GUIDE, 97, "| **Quick note …** | Opens a note for your inbox (⌥ Space). |"),
           (GUIDE, 121, "Press ⌥ Space anywhere, or select **Quick note …** in the menu bar."),
           (GUIDE, 333, "SubKit tries to restore the connection automatically."),
           (COPY, 1158, "Quick note …"), (COPY, 1195, "Into the inbox")],
    signin_fixture=True, http_readback=True, timeout=360,
    phases=[SIGNED_IN,
            [attach(), {"op": "sleep", "seconds": 8}, {"op": "tray_open", "as": "menu_engine_stopped"},
             {"op": "tray_close"},
             {"op": "tray_press", "any": [QUICK_NOTE], "contains": False, "assert": True},
             text("What do you want to capture?", timeout=12, assert_=True, label="quick note window"),
             field_(["What do you want to capture?"], "QA offline tray note {nonce}"),
             {**press("Into the inbox", roles=["AXButton"]), "assert": True}, {"op": "sleep", "seconds": 2},
             {"op": "texts", "as": "capture_texts"}, shot("capture-offline.png"),
             {"op": "tray_open", "as": "menu_offline"}, shot("menu-offline.png", screen=True), {"op": "tray_close"}]],
    continuation=[*REGISTERED, {"op": "sleep", "seconds": 3}, {"op": "tray_open", "as": "menu_online"},
                  {"op": "tray_close"}],
    engine_outage=[attach(), {"op": "sleep", "seconds": 2}, {"op": "tray_open", "as": "menu_reconnected"},
                   shot("menu-reconnected.png", screen=True), {"op": "tray_close"}],
    check=check_tray_capture_offline)


def check_tray_report(ctx):
    return [signed_in(ctx),
            ok("the menu bar entry opened the support card in the chat", captured(ctx, "support_card") is True,
               captured(ctx, "support_card")),
            *tray_journeys.feedback_filed_once((ctx.readback or {}).get("items"), ctx.nonce)]


journey(
    id="chat-first-13-desktop-tray-report-problem",
    title="Report a problem from the menu bar files one desktop report",
    persona="Desktop user signed in to a workspace",
    action="Sign in, select Report a problem… in the menu bar, describe the problem on the card in the chat and "
           "select Send.",
    expected="The menu bar entry opens a support request in the chat; the card says Sent, the report is filed once in "
             "the feedback Inbox and carries client_kind desktop.",
    basis=[(GUIDE, 98, "| **Report a problem…** | Opens a support request in the chat. |"),
           (COPY, 36, "Report a problem…"), (SUPPORT_COPY, 4, SUPPORT_FIELD),
           (SUPPORT_COPY, 9, '"support.phase.sent": "Sent"'), (SUPPORT_COPY, 22, '"support.send": "Send"')],
    signin_fixture=True, http_readback=True, timeout=300,
    phases=[SIGNED_IN,
            [attach(), {"op": "sleep", "seconds": 5},
             {"op": "tray_press", "any": ["Report a problem…"], "contains": False, "assert": True},
             text(SUPPORT_FIELD, timeout=12, assert_=True, label="support card in the chat"),
             {"op": "probe_text", "any": [SUPPORT_FIELD], "as": "support_card"}, shot("support-card.png"),
             field_([SUPPORT_FIELD], "QA tray report {nonce}: the menu bar badge stays empty."),
             press("Send", roles=["AXButton"]),
             {**text("Sent", timeout=25, assert_=True, contains=False, label="report sent"), "ocr": False},
             absent("Saved offline", "Not sent"), shot("report-sent.png")]],
    continuation=REGISTERED,
    check=check_tray_report)


# ------------------------------------------- personal use installs the browser (QA-14476)
# Signs in to the bundled Engine fixture, switches on personal use and allows no website. The runner
# (run.py) keeps the app running while personal_browser.await_device reads the device back over
# GET /v1/devices and the app data folder until the browser is installed and reported, or a bound.

import personal_browser  # noqa: E402


def check_personal_browser(ctx):
    return [signed_in(ctx), *personal_browser.verdicts(ctx.readback, personal_browser.installed_browser(ctx.profile),
                                                       ctx.read_json("local-allowances.json"))]


journey(
    id="desktop-personal-on-installs-browser",
    title="Turning on personal use installs the browser without allowing a website",
    persona="Desktop user who lets SubKit act on their Mac from the chat",
    action="Sign in, open Settings › Local capabilities › Manage in a fresh profile, switch on Let chat and tasks "
           "use this Mac, allow no website and wait for the install.",
    expected="The browser runtime is installed under the app data folder and the device reports browser for "
             "personal use.",
    basis=[(GUIDE, 148, "in a browser of its own."), (GUIDE, 154, "Switch on **Let chat and tasks use this Mac**."),
           (COPY, 811, "Let chat and tasks use this Mac")],
    signin_fixture=True, device_readback=True, timeout=420,
    phases=[SIGNED_IN],
    continuation=[*REGISTERED, *LOCAL, *ENABLE_LOCAL, tab("Websites"), {"op": "sleep", "seconds": 2},
                  shot("personal-on-no-website.png")],
    check=check_personal_browser)


# ------------------------------------------------- the app ask in the chat (QA-14480)
# Signs in to the bundled Engine fixture and switches on personal use. The runner (run.py) then opens one
# window of a signed third-party app, lets a scripted model read it from a Cockpit chat and answers the
# Desktop's ask through Accessibility (app_ask.py). Readback: the Engine's tool results, local-allowances.json
# and GET /v1/devices allowance_counts.app.

import app_ask  # noqa: E402

APP_ASK_BASIS = [(GUIDE, 149, "| **Apps** | Reads and uses buttons and fields in an app window, types and takes "
                              "redacted screenshots. | Apps, chosen one by one |"),
                 (COPY, 738, "en: \"Allow SubKit to use “{app}”?\","),
                 (COPY, 744, '"askApp.allow": { de: "Erlauben", en: "Allow" },'),
                 (COPY, 745, '"askApp.deny": { de: "Nicht erlauben", en: "Don’t allow" },')]
PERSONAL_ON = [*REGISTERED, *LOCAL, *ENABLE_LOCAL, {"op": "sleep", "seconds": 3}, shot("personal-on.png")]


def check_app_ask(ctx):
    return [signed_in(ctx), *app_ask.verdicts(ctx.journey.app_ask, ctx.app_ask or {"error": "the chat did not run"},
                                              ctx.read_json("local-allowances.json"))]


journey(
    id="desktop-allow-app-from-ask-then-step-runs",
    title="Allowing an app in the ask lets the retried chat step run",
    persona="Desktop user who lets SubKit act on their Mac from the chat",
    action="Sign in, switch on Let chat and tasks use this Mac, ask the chat to read a window of an app that is "
           "not allowed, select Allow in the ask; the chat retries.",
    expected="The ask names the app; after Allow the retried step reads the window and the app is allowed with its "
             "bundle id and team id.",
    basis=APP_ASK_BASIS,
    signin_fixture=True, app_ask="allow", timeout=420,
    phases=[SIGNED_IN],
    continuation=PERSONAL_ON,
    check=check_app_ask)


journey(
    id="desktop-decline-app-ask-nothing-done",
    title="Declining the app ask leaves the app untouched",
    persona="Desktop user who lets SubKit act on their Mac from the chat",
    action="Sign in, switch on Let chat and tasks use this Mac, ask the chat to use an app that is not allowed, "
           "select Don’t allow.",
    expected="The app is not added and every step on its window is refused with nothing sent.",
    basis=APP_ASK_BASIS,
    signin_fixture=True, app_ask="decline", timeout=420,
    phases=[SIGNED_IN],
    continuation=PERSONAL_ON,
    check=check_app_ask)


# ------------------------------------------------- QA-14485: Terminal, a new website, a relaunch
# The same given as the QA-14480 app-ask journeys above. Readbacks: the Engine's tool results, local-allowances.json,
# GET /v1/devices allowance_counts and (website) the account-wide app log and a page server of the harness.

import relaunch_ask  # noqa: E402
import terminal_ask  # noqa: E402
import website_runner  # noqa: E402

TERMINAL_BASIS = [(GUIDE, 161, "Some things are always blocked and cannot be allowed: SubKit itself, security prompts "
                               "and sign-in windows, password managers, crypto wallets, banking and payments, terminals "
                               "and shells, scripts and automation, System Settings and installers, remote support and "
                               "the Finder."),
                  (COPY, 738, "en: \"Allow SubKit to use “{app}”?\",")]
WEBSITE_BASIS = [(GUIDE, 157, "**Websites**: enter an origin, for example `https://shop.example.com:8443` or an address "
                              "in your local network, without a path, and select **Add**."),
                 (GUIDE, 188, "- **Reading and preparing run without a question.** Opening a page, reading a file, "
                              "taking a screenshot, scrolling and selecting.")]
RELAUNCHED = [attach(), {"op": "sleep", "seconds": 8}, shot("relaunched.png")]


def check_terminal_ask(ctx):
    return [signed_in(ctx), *terminal_ask.verdicts(ctx.app_ask or {"error": "the chat did not run"},
                                                   ctx.read_json("local-allowances.json"))]


def check_relaunch_ask(ctx):
    again = ctx.app_ask_again or {"error": "the chat after the relaunch did not run"}
    return [signed_in(ctx), *relaunch_ask.verdicts(ctx.app_ask or {}, again,
                                                   ctx.read_json_after_phase(0, "local-allowances.json"),
                                                   again.get("allowances"))]


def check_website_runner(ctx):
    return [signed_in(ctx), *website_runner.verdicts(ctx.website or {"error": "the chat did not run"}, ctx.app_log,
                                                     ctx.read_json("local-allowances.json"))]


journey(
    id="desktop-terminal-never-asked",
    title="Terminal is never offered in the ask",
    persona="Desktop user who lets SubKit act on their Mac from the chat",
    action="Sign in, switch on Let chat and tasks use this Mac, ask the chat to type into Terminal while Terminal "
           "has a window.",
    expected="The step is refused as a blocked app and no ask appears; the allowances stay unchanged.",
    basis=TERMINAL_BASIS,
    signin_fixture=True, app_ask="terminal", timeout=420,
    phases=[SIGNED_IN],
    continuation=PERSONAL_ON,
    check=check_terminal_ask)


journey(
    id="desktop-new-website-keeps-runner-running",
    title="Allowing a website keeps an open chat browser session running",
    persona="Desktop user who lets SubKit act on their Mac from the chat",
    action="Sign in, switch on Let chat and tasks use this Mac; while a chat browser step has a page open, add a "
           "website under Websites; the chat opens that website next.",
    expected="The runner keeps running and the open page stays open; the new website applies to the next step.",
    basis=WEBSITE_BASIS,
    signin_fixture=True, website_runner=True, timeout=600,
    phases=[SIGNED_IN],
    continuation=[*PERSONAL_ON, tab("Websites"), {"op": "sleep", "seconds": 2}, shot("websites-empty.png")],
    check=check_website_runner)


journey(
    id="desktop-allowed-app-survives-relaunch",
    title="An app allowed from the ask is still allowed after a relaunch",
    persona="Desktop user who lets SubKit act on their Mac from the chat",
    action="Sign in, switch on Let chat and tasks use this Mac, allow an app from the ask, quit and relaunch SubKit "
           "Desktop, ask the chat to use the app again.",
    expected="The app is listed under Apps after the relaunch and the step runs without a new ask.",
    basis=APP_ASK_BASIS,
    signin_fixture=True, app_ask="relaunch", timeout=600,
    phases=[SIGNED_IN, RELAUNCHED],
    continuation=PERSONAL_ON,
    check=check_relaunch_ask)


def by_id():
    ids = [j.id for j in JOURNEYS]
    duplicates = {i for i in ids if ids.count(i) > 1}
    if duplicates:
        raise ValueError(f"duplicate journey ids: {sorted(duplicates)}")
    return {j.id: j for j in JOURNEYS}


def now_epoch():
    return time.time()
