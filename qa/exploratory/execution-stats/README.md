# Distinguish quiet operation from missing execution telemetry

An operations lead starts from a fresh synthetic workspace in a UTC Chromium profile, then runs an approved transform-only workflow twice. One attempt succeeds and one throws the fixed synthetic marker `STATS_FIXTURE_FAILURE`. The harness waits through a full empty minute between attempts and reads both individual terminal executions and the failed step. It does not seed outcomes or change the Engine clock.

The released full-series contract promises chronological zero-filled buckets by default and an occupied-only series with `fill=none`. The Overview guide promises an at-a-glance view of completed and failed work. The test independently counts persisted run timestamps, checks the API bucket series, and compares the Overview totals and run-plot geometry. A separately labeled browser-route HTTP 503 is a diagnostic control for the Overview's unreadable state.

- [Release stats reference](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/reference-files-results-signals.en.md#L116-L121)
- [Release Overview guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/intro.en.md#L17-L22)

Run on managed Linux with Docker Compose, Chromium, OpenSSL, jq, and Playwright installed with `npm ci --prefix qa`.

```sh
export QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}'
export QA_PLAYWRIGHT_MODULE="$PWD/qa/node_modules/playwright/index.mjs"
bash qa/exploratory/installed-cockpit-positive/run.sh \
  "$PWD/.runtime/execution-stats-$(date -u +%Y%m%dT%H%M%SZ)" \
  "$PWD/qa/exploratory/execution-stats/journey.mjs"
```

The runner verifies the signature, Engine binary, Compose file and released CLI, then removes only the disposable run resources. The Engine runs the signed Linux binary directly. Its image digest in the release resolver is provenance for the published image. This journey uses no external provider and adds one reviewed goal. Existing usage accounting owns the model and CSV reconciliations.
