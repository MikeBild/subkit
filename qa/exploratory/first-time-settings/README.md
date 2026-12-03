# First-time personal settings

Resolve `v12.1.6` with `QA_RUNTIME=… GITHUB_OUTPUT=… python3 qa/release.py resolve-tag v12.1.6`. Start the verified release Compose on loopback with the resolved image digest and a fresh synthetic tenant. Use the repository's normal loopback Compose override if the managed instance injects proxies. Install the pinned browser driver with `npm ci --prefix qa`.

```sh
QA_BASE=http://127.0.0.1:19731 QA_RUNTIME="$QA_RUNTIME" SUBKIT_BOOTSTRAP_KEY="$SUBKIT_BOOTSTRAP_KEY" \
  node qa/exploratory/first-time-settings/journey.mjs
```

Chromium defaults to `/usr/bin/chromium` and can be selected with `CHROMIUM_BIN`. Each fresh sign-in creates a new browser context. The engine uses its bundled offline mock model. The Chat test follows the actual suggestions into the prepared composer. The connector and workflow inventories are checked before any environment fixtures are installed. The task form exposes both environment options when both synthetic unbound connector fixtures are present. These fixtures have no credentials and are never used to send traffic. The review test uses pure transforms in distinct drafts and leaves without approving after checking the default and manual override.

The regression writes browser captures and a result JSON under `QA_RUNTIME/evidence`. Exit 1 means at least one case failed or was inconclusive. Inspect individual results and clean up only the isolated Compose project and its private environment.

[Released setup guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/set-subkit-up-for-yourself.en.md)
