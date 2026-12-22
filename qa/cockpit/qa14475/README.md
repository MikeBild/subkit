# QA-14475 cockpit journeys

Launcher suite `launcher-qa14475-cockpit` (`qa/journeys/catalog.json`):

- `agent-briefing-two-repositories-retain-independent-domain-scope`
- `anonymous-feedback-retry-after-lost-acceptance`
- `api-caller-sees-product-health-turn-false-when-authority-is-consumed`

```sh
bun qa/runner/cli.ts run --target main --only anonymous-feedback-retry-after-lost-acceptance
```

`local.sh` starts one server-mode Engine from the release pin through `qa/lib/launcher.sh`.
Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`), `QA_EXTERNAL_OBJECT_STORAGE_*` and the Playwright Chromium; a missing or
unreachable dependency writes a blocked verdict per selected journey and exits 77. The signed
CLI is downloaded and checked only when the agent-briefing journey is selected.

`journey.mjs` performs the steps (HTTP, MCP, CLI, Cockpit in Chromium, a synthetic OIDC issuer
and HTTP provider) and writes one observation per journey; `cases.mjs` holds the criteria and
the pure verdicts. `verify.py` checks every HTTP call and execution the journey claims against
the Engine log; Cockpit and CLI requests are counted, not claimed.
