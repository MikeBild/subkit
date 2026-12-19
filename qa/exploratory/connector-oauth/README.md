# Connector browser sign-in

Run against a resolved signed release on managed Linux.

```bash
QA_RELEASE='<resolved release JSON>' \
QA_PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
bash qa/exploratory/installed-cockpit-positive/run.sh /absolute/empty/output \
  "$PWD/qa/exploratory/connector-oauth/journey.mjs"
```

The shared launcher verifies the signed release assets, creates a disposable
self-hosted Engine, binds its dependencies to loopback and records teardown.
The harness uses the released, documented self-hosted networking setting for
the isolated instance. It uses an owned HTTP provider and local subscription
receiver, with a random synthetic OAuth client credential, one-time
authorization code and a checked PKCE exchange. The provider creates its
normal redirect only in response to a browser consent decision.

The [released Sign-in finished reference](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/reference-files-results-signals.en.md#sign-in-finished)
defines both event projections. The browser checks that an already open
Connector list shows exactly one fresh, visible page-level sign-in toast per
decision without navigating. Its title must equal the decision's feedback text,
and the Deny toast's visible description must be exactly `provider_error`.
Toasts that were present before the decision, hidden toasts and a wait that
times out all fail, as `cases.mjs` pins. The API
checks credential presence without reading values, and the receiver records the
event independently. A third connector is the unrelated control. This harness
checks direct OAuth connectors. Shared account fanout and Desktop OIDC are
separate journeys.
