# Workspace rename in Cockpit

A self-hosted workspace administrator updates the workspace name through Cockpit Settings › Workspace. A freshly signed-in member should see the new name under the original workspace ID. The existing authenticated Cockpit app manifest should use the new name without changing its ID, scope or start URL. As a validation control, clearing the name should leave the saved name in place.

The app installation record is prepared through the public Cockpit installation API. The regression reads the manifest served to that existing authenticated browser session. The browser's operating-system app registration is outside this test.

```sh
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/workspace-rename/run.sh /tmp/workspace-rename-evidence
```

Requires managed Linux, Docker Compose, Node, OpenSSL, Python and Chromium. The runner checks the native engine and CLI bytes against the signed release manifest. It uses an offline mock AI provider and removes its own disposable Compose project after the test. [Workspace settings API](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/api/operations/identity-workspace.ts) · [Installed Cockpit contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/installed-cockpit-sessions.en.md)
