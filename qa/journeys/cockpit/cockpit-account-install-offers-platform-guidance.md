# cockpit-account-install-offers-platform-guidance

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/cockpit-app.en.md:33-46. In a browser profile without an installation, Install SubKit opens installation guidance.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open the Cockpit account dialog and verify behavior again after reloading the page.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-install-and-release-history`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/cockpit-app.en.md:33-46. In a browser profile without an installation, Install SubKit opens installation guidance.

Harness: [`qa/exploratory/cockpit-install-and-release-history/journey.mjs`](../../../qa/exploratory/cockpit-install-and-release-history/journey.mjs)
