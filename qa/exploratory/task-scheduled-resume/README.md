# Replay paused and permission-held scheduled tasks

Run on managed Linux with Chromium, Node, Docker Compose, Python, jq and OpenSSL. Three one-time tasks share a real due instant about 95 seconds ahead. The approved control demonstrates that the scheduler processed that instant. The paused task and the task awaiting permission are read independently at the boundary and after the operator's two explicit decisions.

```sh
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/task-scheduled-resume/run.sh /tmp/task-scheduled-resume-evidence
```

The runner uses the signed native Engine and verifies the CLI from the same release. Optional `QA_CANDIDATE_RELEASE_CACHE`, `QA_FIRST_ENGINE_CACHE`, and `QA_FIRST_CLI_CACHE` accept previously acquired release receipts and binaries and still require checksum and signature verification. The shared task-budget provider is a declared loopback synthetic fixture. The test uses fresh accounts, public product surfaces and scoped cleanup.
