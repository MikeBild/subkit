# Replay learned-skill review

Use a fresh synthetic v12.1.6 Engine stack with unique Compose project and loopback ports. Use the pinned release Compose artifact and Engine image in the [runtime evidence](../../../reports/runs/cloud-learned-skills-v12.1.6-20261123/runtime.txt). Apply the [managed Linux proxy overlay](../clipper/compose.cloud.yml) if the Cloud Docker environment injects proxies for internal service requests.

Run `npm ci --prefix qa` from the QA repo root. Create a private `QA_RUNTIME` directory and an `evidence` subdirectory, then place the SHA-256-verified GitHub release binary `subkit-linux-x64` there and mark it executable. Set `QA_BASE` to the loopback Engine URL and `SUBKIT_BOOTSTRAP_KEY` to the disposable stack's bootstrap token.

```bash
node qa/exploratory/learned-skills/journey.mjs
```

The replay uses system Chromium by default, three synthetic actors, a mock LLM, and only documented HTTP, Cockpit and CLI surfaces. Use the unique Compose project's scoped teardown and remove its disposable credentials afterward. The [run report](../../../reports/runs/cloud-learned-skills-v12.1.6-20261123/) distinguishes capture acceptance, skill review, and briefing delivery.
