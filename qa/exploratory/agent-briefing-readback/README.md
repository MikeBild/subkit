# Replay coding-agent briefing and MCP readback

On managed Linux with Docker Compose, Node.js, Chromium and Playwright,
set QA_RELEASE to the published release metadata accepted by
qa/release.py, and QA_AGENT_CLI to the Linux release CLI path. For
example, for the captured release:

```sh
export QA_RELEASE='{"tag":"v12.1.6","release_id":455339059,"product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}'
export QA_AGENT_CLI=/path/to/subkit-linux-x64
bash qa/exploratory/agent-briefing-readback/run.sh /path/to/empty-evidence
```

Set QA_PLAYWRIGHT_MODULE to an absolute Playwright index.mjs path if
Playwright is installed outside the QA checkout. Optionally pass a local
engine binary using QA_AGENT_ENGINE_CACHE. Both binaries are checked
against the signed release. The temporary stack, HOME and project
directories are owned by the run and are cleaned up.
