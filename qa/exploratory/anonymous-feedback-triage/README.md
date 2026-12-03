# Signed-out feedback triage and acceptance retry

Use managed Linux with Docker Compose, OpenSSL, jq, Chromium and `npm ci --prefix qa`. Run each mode on its own new Engine. The three JSON requests in the retry case use the released per-address allowance.

```sh
export QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}'
case_dir="$PWD/qa/exploratory/anonymous-feedback-triage"
for mode in triage retry; do
  QA_ANONYMOUS_FEEDBACK_MODE="$mode" bash qa/exploratory/installed-cockpit-positive/run.sh \
    ".runtime/anonymous-feedback-$mode" "$case_dir/journey.mjs"
done
```

The triage case uses the real login-page form, then verifies the support workspace received one report and the same PNG bytes. The operator discards the resolved synthetic item and opens it in a fresh signed-in context, verifying its content and attachment still exist. Signed-out delivery and file retrieval repeat an earlier baseline as controls.

The JSON retry case uses the documented anonymous endpoint. The fixture drops the first acceptance at the owned client's caller boundary after the actual response, then retries the exact payload with the same request ID. The authenticated support browser reads the original item and file before and after retry. A later report with a different ID remains separate. The released HTML form does not expose this client request ID option.

[Released feedback guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/send-feedback.en.md#without-signing-in)
