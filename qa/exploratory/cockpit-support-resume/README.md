# Cockpit support handoff and investigation resume

[Tagged navigation and error notice contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/find-your-way-in-the-cockpit.en.md#L19-L60)

The support operator has a real stored synthetic text file. A browser-only fixture replaces only the Files list GET while the interruption is enabled, with HTTP 503, a synthetic correlation ID, and a machine-readable code. The harness captures the actual browser response and reads the real Chromium clipboard after the user activates the notice's copy action. The time is the Cockpit observation time. It is checked against the independently measured request interval. The retry action reaches the released Engine, and a fresh browser reload plus independent HTTP metadata/content read verifies the existing file.

The active catalog retired the analyst case after #1090 removed the side panel, its width setting and its tabs. The support error and retry case remains in the catalog. For the historical v12.1.6 reproduction below, the analyst opens a real synthetic workflow with audit history, selects Details and History, and resizes the panel using keyboard arrow keys. Chromium is fully closed and reopened with the same browser profile. The analyst reopens the saved workflow URL explicitly, since the guide promises persistence of the panel preferences and leaves automatic restoration of the workflow route unspecified. A narrow viewport uses the overlay; closing it retains the workflow route. An independent profile is a comparison control. Prior focus-restoration, object switching, runbook and statistics cases are outside this scope.

From private QA main on managed Linux with Docker Compose, Chromium, jq and Playwright installed via `npm ci --prefix qa`:

```sh
export QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}'
export QA_PLAYWRIGHT_MODULE="$PWD/qa/node_modules/playwright/index.mjs"
bash qa/exploratory/installed-cockpit-positive/run.sh \
  "$PWD/.runtime/cockpit-support-resume-$(date -u +%Y%m%dT%H%M%SZ)" \
  "$PWD/qa/exploratory/cockpit-support-resume/journey.mjs"
```
