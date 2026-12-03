# Replay confidential workflow recovery

Run on managed Linux with Docker Compose, Chromium, Node, Python, jq and OpenSSL. The isolated receiver returns HTTP 401 for one generated fixture credential and HTTP 200 for a separate generated fixture credential. It records credential class, path and status. The journey runs equivalent standard and sensitive workflows, reads the released browser, API and CLI surfaces, replaces the credential in Cockpit and reruns as the original caller. The regression deliberately returns nonzero if the confidential sign-in action routes away from the relevant connector.

```sh
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/confidential-failure-recovery/run.sh /tmp/confidential-failure-evidence
```

Optional `QA_CANDIDATE_RELEASE_CACHE`, `QA_FIRST_ENGINE_CACHE`, and `QA_FIRST_CLI_CACHE` let the runner reuse signed release receipts and artifacts. It still checks the detached signature and signed hashes before launch. Use a new output directory.
