import html
import json
import re
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit
from urllib.request import HTTPErrorProcessor, ProxyHandler, Request, build_opener

WORKSPACE_EGRESS_ALLOW = {"class": "egress", "area": "workspace", "connector_id": None, "operation": None, "mode": "allow"}


class _NoRedirect(HTTPErrorProcessor):
    def http_response(self, request, response):
        return response

    https_response = http_response


_client = build_opener(ProxyHandler({}), _NoRedirect)


def _workspace_egress(rule):
    return (rule.get("class") or "egress") == "egress" and rule.get("area") == "workspace" \
        and not rule.get("connector_id") and not rule.get("operation")


def _call(base, path, cookie=None, method="GET", body=None, headers=None):
    request = Request(urljoin(base, path), data=body, method=method,
                      headers={**({"Cookie": cookie} if cookie else {}), **(headers or {})})
    try:
        response = _client.open(request, timeout=30)
    except HTTPError as error:
        response = error
    with response:
        return response.status, response.headers, response.read()


def api_key_session_cookie(base, key):
    status, _, page = _call(base, "/v1/identity/login/start?redirect_to=/cockpit", headers={"Accept": "text/html"})
    link = re.search(r'<a\b[^>]*data-testid="auth-provider-api-key"[^>]*>', page.decode("utf-8", "replace"))
    href = re.search(r'href="([^"]+)"', link.group(0)) if link else None
    if not href:
        raise RuntimeError(f"API-key sign-in is not offered: HTTP {status}")
    choice = parse_qs(urlsplit(html.unescape(href.group(1))).query)
    form = urlencode({"provider": choice.get("provider", [""])[0], "login_state": choice.get("login_state", [""])[0],
                      "api_key": key}).encode()
    status, headers, _ = _call(base, "/v1/identity/login/start", method="POST", body=form,
                               headers={"Content-Type": "application/x-www-form-urlencoded"})
    cookie = "; ".join(value.split(";")[0] for value in headers.get_all("Set-Cookie") or [])
    if status != 302 or not cookie:
        raise RuntimeError(f"API-key sign-in failed: HTTP {status}")
    return cookie


def _key_json(base, key, path, method="GET", body=None, expected=200):
    status, _, raw = _call(base, path, method=method, body=json.dumps(body).encode() if body is not None else None,
                           headers={"Authorization": "Bearer " + key,
                                    **({"Content-Type": "application/json"} if body is not None else {})})
    if status != expected:
        raise RuntimeError(f"{method} {path}: HTTP {status}")
    return json.loads(raw) if raw else None


def _allow_with_cookie(base, cookie):
    def read(path, **options):
        status, _, raw = _call(base, path, cookie, **options)
        if status != 200:
            raise RuntimeError(f"{options.get('method', 'GET')} {path}: HTTP {status}")
        return json.loads(raw)

    csrf = read("/v1/cockpit/bootstrap")["csrf_token"]
    current = read("/v1/workspace/approval-rules")
    if any(_workspace_egress(rule) and rule.get("mode") == "allow" for rule in current["rules"]):
        return current
    rules = [rule for rule in current["rules"] if not _workspace_egress(rule)] + [WORKSPACE_EGRESS_ALLOW]
    body = json.dumps({"expected_tenant_id": current["tenant_id"], "revision": current["revision"],
                       "rules": rules, "adopt": []}).encode()
    return read("/v1/workspace/approval-rules", method="PUT", body=body,
                headers={"Content-Type": "application/json", "X-Subkit-CSRF": csrf})


def allow_workspace_egress(base, key):
    if _key_json(base, key, "/v1/identity/whoami")["kind"] == "user":
        return _allow_with_cookie(base, api_key_session_cookie(base, key))
    admins = [user for user in _key_json(base, key, "/v1/identity/users")["items"] if user.get("role") == "admin"]
    owner = next((user for user in admins if user.get("status") == "active"), admins[0] if admins else None)
    if owner is None:
        raise RuntimeError("No workspace administrator can sign in to change Egress")
    expires = (datetime.now(timezone.utc) + timedelta(minutes=15)).strftime("%Y-%m-%dT%H:%M:%SZ")
    issued = _key_json(base, key, "/v1/identity/api-keys", "POST", {
        "owner_kind": "user", "owner_id": owner["id"], "name": "Workspace Egress setup", "expires_at": expires,
    }, expected=201)
    try:
        return _allow_with_cookie(base, api_key_session_cookie(base, issued["plaintext_key"]))
    finally:
        _call(base, "/v1/identity/api-keys/" + issued["id"], method="DELETE", headers={"Authorization": "Bearer " + key})
