# cockpit-settings-help-report-opens-bug-composer-without-sending

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open the report form from Settings Help, see the bug mode, and close the composer without submitting.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open the report form from Settings Help, see the bug mode, and close the composer without submitting.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-settings-navigation-b`

**Then (acceptance criteria):**

1. The Settings Report action opens the feedback composer in bug mode with diagnostics selected; dismissing it leaves Settings in place without submission.

Harness: [`qa/exploratory/cockpit-settings-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-settings-navigation-b/journey.mjs)
