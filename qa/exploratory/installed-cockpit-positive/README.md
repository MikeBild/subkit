# Replay installed Cockpit member journeys

Run on managed Linux with Chromium, Node, Docker Compose, Python, jq and OpenSSL. The runner uses a signed native v12.1.6 Engine. The ordinary synthetic member establishes a documented browser installation through the signed-in HTTP route with its own CSRF token, and the same browser profile reopens the scoped Cockpit with its service worker. The test leaves browser policy intact.

```sh
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/installed-cockpit-positive/run.sh /tmp/installed-cockpit-evidence
```

Use a new output directory. Optional `QA_CANDIDATE_RELEASE_CACHE`, `QA_FIRST_ENGINE_CACHE`, and `QA_FIRST_CLI_CACHE` accept previously acquired release receipts and binaries. The runner checks detached signature and signed hashes before launch. The browser multipart navigation drives the actual declared share target and its normal import dialog. It represents a controlled browser handoff, with no native share sheet.
