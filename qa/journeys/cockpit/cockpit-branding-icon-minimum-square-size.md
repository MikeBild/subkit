# cockpit-branding-icon-minimum-square-size

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Accept a 512px Cockpit app icon and preserve it when a 511px icon is refused  
**Who:** Workspace owner  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Upload and save a 512px PNG through the branding editor, then try to replace it with a 511px PNG.  
**Read back through:** Cockpit in Chromium and independent member HTTP  
**Status:** automated · suite `launcher-cockpit-branding-boundary`

**Then (acceptance criteria):**

1. A square 512px PNG saves successfully. A square 511px PNG is refused and the saved revision and icon URLs are preserved.

Harness: [`qa/exploratory/cockpit-branding-boundary/journey.mjs`](../../../qa/exploratory/cockpit-branding-boundary/journey.mjs)
