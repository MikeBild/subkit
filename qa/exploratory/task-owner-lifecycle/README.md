# Replay scheduled task ownership lifecycle

Run on managed Linux with Docker Compose, Chromium, Node, Python, jq and OpenSSL. The runner uses a signed native release engine and the offline mock provider. The synthetic member creates the scheduled task through the public API. Standing permissions, start, deactivation and resume use actual Cockpit controls. Public identity operations re-invite the same synthetic member without carrying forward the revoked key.

```sh
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/task-owner-lifecycle/run.sh /tmp/task-owner-lifecycle-evidence
```

An optional `QA_CANDIDATE_RELEASE_CACHE` supplies a previously resolved release receipt, signed manifest and Compose artifact. `QA_FIRST_ENGINE_CACHE` and `QA_FIRST_CLI_CACHE` can supply cached release binaries. Signed checksums are checked before use. Use a fresh output path.
