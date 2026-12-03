# Native normal server sign-in fixture

This fixture unlocks the **normal** signed-Desktop connection path after a
disposable loopback engine and a synthetic browser identity have been provisioned.
It is intentionally separate from the local-workspace onboarding probe.

## Boundaries

- The engine origin must be one exact `http://127.0.0.1:PORT` origin. The evidence finalizer rejects non-loopback
  hosts, paths, credentials, queries and missing ports.
- The Desktop profile must be newly created below `QA_RUNTIME`.
- A visible signed Desktop instance performs the ordinary UI path:
  **Get started → server address → Check connection → Next → Open browser**.
- A normal system browser signs in a synthetic account and the server returns
  `subkit://callback`; neither test code nor fixtures write profile state,
  cookies, codes, PKCE values or callbacks.
- Only a safe structural receipt is retained. It does not include cookies,
  browser data, profile paths, credentials, codes, or the raw installation id.

## Why this is the correct contract

The published v12.1.6 Desktop guide says that a user checks a server, chooses
**Open browser**, confirms the device in the browser, and receives
**Device registered**. The release sign-in protocol requires a service
descriptor, PKCE S256 and the `subkit://callback` handoff. Desktop's
`LoginController` persists a signed-in profile only after it receives that
callback and the server accepts `POST /v1/identity/desktop-session`.

The verifier records the matching-profile count before launch and checkpoints the
new active installation only after the visible browser flow. After launching a
second signed app process with that same profile, the verifier requires a fresh
authenticated workspace readback tied to the fixture challenge, exact origin,
profile, and installation. It checks the workspace fingerprint against the
tenant returned by signed Engine bootstrap.

The verifier accepts a private readback file from a fixture observer via
`QA_DESKTOP_NORMAL_LOGIN_AUTHENTICATED_READBACK`. The observer must query the
relaunched app's authenticated server session and record HTTP 200, the
`workspaceSha256` from that response, and `observedAtNs`. It must also bind the
result to the private fixture challenge, `origin`, `profilePathSha256`,
`profileIdSha256` and `installationSha256` in the checkpoint. The private
observer file and checkpoint stay out of the artifact.

The hosted workflow arms before relaunch and invokes
`fixture-bound-workspace-readback.py` to observe a fresh signed Engine request.
The observer correlates it to the disposable database row. The raw private
receipt stays below QA_RUNTIME and loses its challenge and origin in the
uploaded copy. A structural `profiles.json` match alone remains inconclusive.
