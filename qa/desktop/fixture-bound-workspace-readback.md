# Fixture-bound native workspace readback

`fixture-bound-workspace-readback.py` is the only producer accepted as the
post-relaunch server proof for a native Desktop journey.  It is intentionally
not a replacement for the signed app's visible actions.

It binds all of these facts without reading a cookie, Keychain item, OIDC code,
or raw response body:

1. the exact disposable Desktop profile's active installation;
2. a **fresh**, post-arm, normal app request
   `GET /cockpit/i/<installation>/api/v1/cockpit/bootstrap` with Engine result
   `200`;
3. that same active Desktop installation's private-fixture database row;
4. the expected synthetic OIDC subject and bootstrap-created workspace.

The receipt publishes only hashes, result class, request class and timestamps.
The Engine log, profile, database password and raw UUIDs remain job-scoped.

## Fixture contract

The bundled fixture must create this mode-`0600` file before it hands control
to the visible Desktop driver:

```
$QA_RUNTIME/bundled-server-oidc/fixture-readback-context.json
```

Its private shape is:

```json
{
  "schema_version": 1,
  "actor_subject": "qa-desktop-fixture-user",
  "engine_log": "logs/engine.log",
  "postgres": {
    "libpq": "/absolute/path/inside/verified/SubKit.app/.../postgres/lib/libpq.5.dylib",
    "password_file": "/absolute/mode-0600/path/below/QA_RUNTIME/bundled-server-oidc/db-password",
    "port": 0,
    "database": "postgres",
    "user": "subkit"
  }
}
```

The fixture writer must keep the generated PostgreSQL password in
`db-password` mode `0600`; it must not write that secret to the context,
logs, environment receipts or uploaded evidence.  The existing fixture cleanup
must remove both files.  The context is private runtime state, not an artifact.

## Exact hand-off to the native sign-in driver

After `normal-server-signin-receipt.py --phase relaunch`, but **before**
launching the second signed Desktop process, arm one scoped challenge:

```bash
readback_root="$QA_RUNTIME/native-normal-server-signin"
readback_challenge="$readback_root/workspace-readback-challenge.json"
readback_receipt="$readback_root/relaunch-readback.json"

python3 qa/desktop/fixture-bound-workspace-readback.py arm \
  --runtime "$QA_RUNTIME" \
  --profile "$profile" \
  --origin "$origin" \
  --state "$readback_root/receipt-state.json" \
  --output "$readback_challenge"
```

Run the second signed app and let its normal Cockpit window load.  After the
existing relaunch observation, produce the proof and pass it only to the
existing normal sign-in receipt:

```bash
python3 qa/desktop/fixture-bound-workspace-readback.py observe \
  --runtime "$QA_RUNTIME" \
  --profile "$profile" \
  --origin "$origin" \
  --state "$readback_root/receipt-state.json" \
  --challenge "$readback_challenge" \
  --context "$QA_RUNTIME/bundled-server-oidc/fixture-readback-context.json" \
  --output "$readback_receipt"

QA_DESKTOP_NORMAL_LOGIN_AUTHENTICATED_READBACK="$readback_receipt" \
  QA_DESKTOP_NORMAL_LOGIN_PROFILE="$profile" \
  bash qa/desktop/normal-server-signin-fixture.sh
```

A missing, stale, wrong-installation, wrong-workspace, non-desktop, revoked, or
wrong-subject observation stays `inconclusive`; it cannot become a native
pass.  The menu workflow uses the prior verified receipt as a prerequisite and arms a
distinct challenge immediately before the normal Open SubKit menu action. The
proof must use that challenge and match the earlier authenticated actor,
workspace, and installation. Only de-identified copies go into evidence.
The signed bundle carries libpq and omits psql. The native producer uses the
bundled client library for its single read-only correlation query.

## Remote regression

No native test was run while this was authored.  The managed Linux mechanical
preflight can run:

```bash
python3 qa/desktop/test-fixture-bound-workspace-readback.py
```

It covers one verified synthetic receipt and rejects unrelated traffic, a
pre-arm cached request, a different workspace and an unexpected actor.  It
does not claim a macOS result.
