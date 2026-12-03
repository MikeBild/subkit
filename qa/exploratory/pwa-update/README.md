# Cockpit update and draft preservation

Run on managed Linux with Chromium, Node, Playwright, Docker Compose, OpenSSL
and jq. Supply the official `v12.1.5` and `v12.1.6` release assets in separate
directories named for the tags. Each directory needs `engine_linux_x64`,
`docker-compose.yml`, `SHA256SUMS`, `SHA256SUMS.sig` and the GitHub release
metadata saved as `assets.json`. The launcher checks the published signatures
and checksums before executing either engine.

```bash
bash qa/exploratory/pwa-update/run.sh /absolute/release-assets /absolute/new-evidence-dir
```

Set `QA_PLAYWRIGHT_MODULE` to the absolute Playwright module path if the
standard package resolution does not find Playwright. The fixture uses a
synthetic member, isolated Compose data and an isolated Chromium context.
It preserves one origin, database, object store and session secrets across the
binary replacement and verifies both Engine versions from live health responses.

The user enters a unique unsent draft, observes the version notice, uses the
visible Reload affordance, and honors the dirty guard by clearing the draft
before attempting Reload again. The replay records browser refresh separately
if the product action cannot be clicked after clearing. A fresh signed-in
browser context and authenticated conversation inventory check for unintended
posts. The harness reports transport mode and may only award standalone
coverage if Chromium actually reports standalone display mode. It changes
no browser installation policy. No external provider receives user input.
