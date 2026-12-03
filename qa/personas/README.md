# SubKit v12.1.6 persona journeys

The private GitHub Actions workflow runs seven personas against an isolated
installation of the released engine and CLI. On a hosted runner, each attempt
creates a fresh Compose project, volumes, browser contexts and synthetic keys.
It uses the functional QA bootstrap, release checksum verifier and evidence
filters. The authority journey uses the documented permissive egress setting to
reach a local Compose fixture. Only a successful POST with the expected
synthetic body increments the delivery count. The fixture and Cockpit bind to
runner loopback. The workspace uses a mock model.

[Persona definitions](personas.json) describe permissions, starting state,
actions, assertions and evidence. The draft journey uses the public HTTP API.
The human reviewer uses genuine, distinct Cockpit sessions via the documented
[pair-approval routes](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/reference-pair-invites-pause.en.md).
The CLI and MCP journeys compare the same execution, and the observer reads it
as a viewer. The schedule checks state changes with a future UTC cron.

Push a change to the suite to trigger the workflow. Once it is on the default
branch, use the workflow's **Run workflow** control for manual dispatch. To
repeat on a fresh runner, rerun all jobs. Each attempt has its own artifact
containing one schema-versioned JSON result per journey, allowlisted engine
events and container state, runner phase and relevant Cockpit screenshots.
Evidence excludes HTTP bodies, tokens, raw CLI output and Playwright traces.
Screenshots are taken in known views, with input fields masked. Raw Playwright
error messages are suppressed because they can include request details.

For a local run from the repo root on Linux with Docker Compose, Node.js and
Python, install the shared browser dependency with
`(cd qa && npm ci && npx playwright install --with-deps chromium)`
and run `bash qa/personas/run.sh`.
