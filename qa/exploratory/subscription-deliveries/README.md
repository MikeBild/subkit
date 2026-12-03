# Outbound subscription operations

Run the released CLI against a disposable signed Engine. The on-call operator identifies a failed attempt from the CLI's history, restores the owned receiver, and replays that attempt. The integration maintainer changes one active destination and confirms fresh routing and retained historical destinations. The paused, empty-history URL change is already covered separately.

- [Released CLI create and patch](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/subkit/src/commands/subscriptions.ts#L87-L131)
- [Released CLI delivery history and replay](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/subkit/src/commands/subscriptions.ts#L162-L201)
- [Released engine-client replay route](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/subkit/src/engine-client/events.ts)
- [Released replay envelope and history path](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/webhooks/outbound/replay.ts)
- [Released self-hosted egress setting](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/run-the-engine.en.md#L93-L108)

The test uses ordinary HTTPS-capable subscription commands and explicit HTTP loopback fixtures accepted by this build; the fixture uses the documented self-hosted permissive setting in a disposable Engine only. The runner pins Engine traffic to loopback via its proxy setup. The payload contains synthetic workflow/execution IDs and release-generated fields. The journal records payloads, hashes and signature presence, omitting signature bytes and fixture secrets. The browser session only approves the inert workflow fixture. The user decisions under test are CLI operations.

Replay is verified during the interval before the original attempt's scheduled automatic retry. A single explicit replay is expected to add a success entry without rewriting the original attempt or the sibling. The test does not assume cancellation of the scheduled retry or exactly-once delivery. It deactivates the fixture subscription after measurement.

On managed Linux with Docker Compose, Chromium, OpenSSL, jq and Playwright installed via `npm ci --prefix qa`:

```sh
export QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}'
export QA_PLAYWRIGHT_MODULE="$PWD/qa/node_modules/playwright/index.mjs"
bash qa/exploratory/installed-cockpit-positive/run.sh \
  "$PWD/.runtime/subscription-deliveries-$(date -u +%Y%m%dT%H%M%SZ)" \
  "$PWD/qa/exploratory/subscription-deliveries/journey.mjs"
```
