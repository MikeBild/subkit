# Browser feedback recovery

Run in managed Linux with Docker Compose, Chromium, Node.js, jq and the normal release resolver dependencies.

```sh
bash qa/exploratory/feedback-offline/run.sh
```

The runner resolves and verifies the v12.1.6 release, uses a loopback-only Compose project, installs the pinned Playwright dependency, and uses an offline mock model. The reader is a separate synthetic member in a fresh browser context for each readback. Set `QA_HOST_PORT`, `QA_DB_PORT`, `QA_OUTPUT_ROOT`, or `CHROMIUM_BIN` to select available resources. The script prints the evidence directory and removes its own Compose project and credentials at exit.

The offline test uses Chromium offline emulation. On the first reconnect a test-only transport fault drops the response after the real server has accepted the report. The browser queue performs the retry after its backoff. The test does not issue a separate synthetic feedback POST. The second case covers explicitly attached text and its independent download with diagnostics off, including the documented different treatment of email addresses in message text and attachments. The last case sends a deliberately malformed synthetic image through the real browser dialog and follows the real server refusal, Retry, reload and correction.

The JSON has one stable ID per user goal and retains observed errors. Exit 1 means at least one goal failed or was inconclusive. The earlier ordinary consent flow is outside this run's denominator.

[Released feedback guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/send-feedback.en.md)
