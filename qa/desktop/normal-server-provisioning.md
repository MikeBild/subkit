# Bundled signed Engine server fixture (macOS): v12.1.6

## Corrected conclusion

The signed Desktop bundle contains a separately executable engine at
`Contents/Resources/local/engine`. The release build compiles the same
`apps/engine/src/index.ts` entry as the Linux Engine for
`bun-darwin-arm64`; it is not compiled as a local-workspace-only binary.

`LocalEngine.startEngine()` applies `SUBKIT_DEPLOYMENT_MODE=local_workspace`
only to the child process it launches. The configuration loader instead defaults
to `server` when that environment variable is absent, and the isolated fixture
sets it explicitly to `server`. This is a supported process configuration, not
a conversion of the Desktop's local workspace.

## Fixture boundary

[bundled-server-oidc-fixture.sh](bundled-server-oidc-fixture.sh) launches only
unmodified resources from an already verified signed Desktop bundle:

- `local/engine` as an independent server-mode process;
- the bundle's `local/postgres/bin/*` against a fresh cluster below
  `QA_RUNTIME/bundled-server-oidc`;
- a verified, loopback-only SeaweedFS S3 service, because server mode
  requires S3-compatible object storage rather than the Desktop filesystem store;
- the disposable generic OIDC authorization-code/PKCE provider in
  [oidc-server-fixture](oidc-server-fixture/).

It uses bootstrap-only process bindings, then the signed release CLI writes and
reads back dynamic runtime settings. It has a separate bootstrap token, database
password, master key, object-store credentials, port range and test root. It neither starts
`LocalEngine` nor reads/writes the Desktop's local-workspace state, launcher
secret, engine log, database, files or user profile.

The guard conditions are deliberate: Apple Silicon macOS, a signed-DMG verifier
assertion, bundle version matching `QA_VERSION`, valid code signature, exactly
the bundle's Engine/PostgreSQL paths, a SHA-256-pinned SeaweedFS darwin/arm64
release and readiness probes for PostgreSQL, S3, OIDC and Engine. A missing
dependency is a blocked fixture, never a fallback to filesystem storage.

## Invocation and two user paths

After the existing signed-DMG workflow has extracted and verified exactly one
app under `QA_RUNTIME`, set:

```bash
export QA_DESKTOP_RELEASE_VERIFIED=true
export QA_DESKTOP_APP="$QA_RUNTIME/SubKit.app"
python3 qa/desktop/prepare-seaweedfs.py
bash qa/release.sh subkit-darwin-arm64
export QA_CLI="$QA_RUNTIME/subkit-darwin-arm64"
chmod +x "$QA_CLI"
bash qa/desktop/bundled-server-oidc-fixture.sh
```

The stage prepares, but does not falsely execute, both normal user paths:

1. **Browser OIDC**: a person can open the Engine's normal generic-OIDC login
   page, use the visible fixture IdP page and obtain the ordinary browser
   session.
2. **Desktop PKCE**: the signed Desktop UI can connect to the same loopback
   origin, open the system browser and request the real Desktop confirmation.

Only after a human/AX-controlled UI run completes the second path should the
existing `normal-server-signin-fixture.sh` be called with its disposable
profile. The fixture itself never submits confirmation, calls
`subkit://callback`, exchanges a Desktop code, stores a cookie, writes a
profile or reports native sign-in as passed.

## Evidence and pending validation

The stage retains sanitized runtime-setting and fixture receipts,
`QA_RUNTIME/evidence/bundled-server-fixture.json`, with code-signature-gated
Engine hash, server/IdP/S3 loopback origins and explicit pending status. Private
keys, bootstrap token, generated API key, database/object-store credentials and
raw logs remain job-local and are removed in teardown.

No hosted job has been dispatched for this new fixture. It needs code review,
then the existing Linux OIDC preflight and one consolidated macOS validation.
