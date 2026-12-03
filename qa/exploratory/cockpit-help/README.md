# Cockpit Help and documentation journeys

Run on managed Linux with Docker Compose, Chromium, Node, OpenSSL and the QA Playwright dependency. The runner verifies the signed v12.1.6 Compose and CLI checksums and matches the running engine binary and image config. It creates two disposable admin users and signs in through the normal Cockpit form in separate Chromium contexts.

```bash
npm --prefix qa ci
QA_RESULTS="$PWD/.runtime/help-evidence" bash qa/exploratory/cockpit-help/run.sh
```

Use a new evidence directory for each run. `QA_RELEASE_CACHE` may point to the release files. `QA_PLAYWRIGHT_MODULE` and `QA_CHROMIUM_EXECUTABLE` optionally point to the browser tools.

| Goal | Acceptance |
| --- | --- |
| Locate the budget editor to help a teammate | Use the account menu’s Documentation entry, search for **AI budget**, open the matching chapter, then follow **Settings › Budget** to the actual raised-limit choices. Compare with the public workspace spend-limit API. |
| Locate a localized feature guide | Search the German documentation for the features index and follow the Branding row’s link into the localized guide. |
| Locate the workspace branding editor | Follow the claimed **Operations › Appearance** path and look for the actual branding form. The Workspace route and public branding readback are controls. Repeat the same workflow in English to check whether the documentation problem is specific to German. |
| Resume a guide where you left off | Compare **Set a price** and **Export** in one guide, then use browser Back to restore its original heading, active contents entry and viewport position. |

The primary test boundary is normal navigation and the intended destination. No branding or spend limit change is needed. English and German are explicitly documented. Unsupported-locale fallback is outside these cases. [Released features index](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/features.en.md#cockpit-and-installed-app)
