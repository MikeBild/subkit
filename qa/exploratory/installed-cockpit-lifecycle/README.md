# Scoped Cockpit sign-out and installation replacement

Run on managed Cloud Linux from the QA root with Chromium, Docker Compose, Node, jq, OpenSSL and Playwright.

```sh
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/installed-cockpit-lifecycle/run.sh .runtime/installed-cockpit-lifecycle
```

The launcher provisions two isolated signed self-hosted workspaces and uses one Chromium context for every tab. Regular Cockpit A and its app share an origin and cookie jar. Workspace B is a separate-loopback-origin control. Its independence does not establish same-origin cross-workspace isolation.

Installation, app sign-out, revocation and reinstallation are triggered through Cockpit buttons. Bootstrap HTTP reads confirm identities and retired routes without changing state. Managed Chromium policy prevents OS app registration, so the replay covers the scoped web lifecycle. The two signed stacks and synthetic coordination data are removed on exit.

[Installed Cockpit session contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/installed-cockpit-sessions.en.md) · [App user guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/cockpit-app.en.md)
