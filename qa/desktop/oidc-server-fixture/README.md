# Signed Engine + disposable OIDC Desktop preflight

This is a Linux-only preparation for the two-runtime Desktop test path:

1. a verified released **Linux Engine** runs in a job-scoped Docker container or as the signed Linux executable;
2. a loopback-only disposable OIDC provider implements normal authorization-code + PKCE;
3. a real Chromium browser follows the Engine's generic OIDC redirect and reaches the Engine's visible Desktop confirmation screen.

It does **not** run or emulate the native macOS callback. In particular it never submits the confirmation form, follows `subkit://callback`, exchanges a Desktop code, writes a Desktop profile, or treats the result as a native sign-in.

## Why generic OIDC is supported

The v12.1.6 Engine configuration schema permits an `auth.providers[]` entry with `protocol: "oidc"`, a loopback issuer and a public client. Its OIDC adapter performs discovery, authorization-code exchange, nonce validation and S256 PKCE. Desktop itself opens `/v1/identity/desktop-login/start`; the server requires a normal browser session before rendering its confirmation form. The fixture therefore uses no API key for browser or Desktop authorization.

The isolated bootstrap call creates the first self-hosted test tenant and
matching synthetic user. The signed CLI uses its generated admin key only to
configure the disposable Engine origin and provider in production runtime
settings. The runner discards the key before Chromium starts. The fixture
provider's verified email matches the synthetic user through the configured
`link_by_email` rule.

## Runner contract

The existing managed Linux job must first run the release resolver and preparer, so these variables are populated:

- `QA_RUNTIME` and `QA_VERSION`
- `SUBKIT_IMAGE`, pinned and verified by `qa/release.py prepare`
- `$QA_RUNTIME/evidence/docker-compose.yml`, downloaded from the signed release
- `$QA_RUNTIME/subkit-linux-x64`, downloaded with `qa/release.py download subkit-linux-x64` and made executable

Then execute:

```bash
bash qa/desktop/oidc-server-fixture/run.sh
```

The script needs Docker, Node 20+ and the repository's Playwright dependency. Set
`QA_CHROMIUM_EXECUTABLE` if using a system Chromium. The script binds only
loopback. PostgreSQL and the object store come from the release Compose file.

The default Engine mode uses the digest-pinned release image with host
networking. If the worker cannot unpack that image, use
`QA_OIDC_ENGINE_MODE=binary` with the released `engine_linux_x64` in
`$QA_RUNTIME`. Download it with `qa/release.py`'s download helper and the
resolved signed manifest digest. The runner checks the digest again before
executing it. The browser checks and Compose services are the same in both
modes.

For the fresh Desktop handoff regression, run the same fixture with
`QA_OIDC_COLD_START=1`. The browser begins at the Desktop start route without
an existing session. It checks the released work-account link in the Engine,
the exact Continue button at the fixture issuer, and then the signed Engine's
Desktop consent form. The regression checks roles, exact labels and endpoint
paths, and stops before consent. It retains paths without query strings.

The runner retains a structural browser receipt, sanitized Engine and fixture
events, and a scoped teardown receipt under `$QA_RUNTIME/evidence` with the
`desktop-oidc-` prefix. Browser sign-in is passed only when it returns to
Cockpit. The separate Desktop authorization case records visible confirmation
and stays inconclusive beyond that boundary. A missing receipt or a failed
prerequisite cannot count as a pass.

## Native next step

The signed macOS Desktop bundle includes an independently executable,
`Contents/Resources/local/engine` that is compiled from the same Engine entry
point. Its normal Desktop launcher chooses `local_workspace` through a child
process environment variable; that is not a binary mode lock. The new
[bundled-server-oidc-fixture](../bundled-server-oidc-fixture.sh) starts this
unmodified signed Engine separately with `SUBKIT_DEPLOYMENT_MODE=server`, a
fresh bundled PostgreSQL cluster and loopback MinIO-compatible S3 service.

That colocated macOS topology removes the earlier need for a Linux VM or private
TLS route: Desktop may legitimately use the fixture's loopback HTTP origin. The
fixture still does not claim native sign-in. A later signed Desktop UI run must
perform visible browser sign-in, receive the OS callback and then use
`normal-server-signin-fixture.sh` for profile/install readback. No credentials,
cookies, OIDC codes or raw private endpoint values may be uploaded.
