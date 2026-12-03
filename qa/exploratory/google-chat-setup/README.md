# Google Chat connector diagnosis

From QA main on managed Linux x86_64, use the recurring runner below with Docker Compose, Node, Python, GitHub CLI and the release registries available.

The replay verifies the selected signed release and starts an isolated engine and local receiver. The single business goal is to diagnose a disabled Chat API and recheck the same connection after enabling it on the fixture. The receiver implements the exercised `GET /v1/spaces` response and legacy Google API error shape. The probe uses a synthetic bearer credential and explicit local path to avoid real OAuth or Google service traffic. The provider console URL is checked as returned text. No message is sent.

## Recurring managed runner

Use `bun qa/runner/cli.ts run --target main --suites google-chat-setup`. The runner supplies the resolved signed release and an empty evidence destination. The suite independently verifies the same release, emits one `spec-results.json` case under the existing reviewed goal ID, and requires successful inventory of its containers, volumes and networks at teardown.
