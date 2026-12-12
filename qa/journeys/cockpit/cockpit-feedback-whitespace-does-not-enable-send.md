# cockpit-feedback-whitespace-does-not-enable-send

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/send-feedback.en.md:22-27 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:429-439. Blank feedback cannot be sent, but a substantive message enables Send.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Exercise the feedback composer and independently check that no inbox record was sent.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-feedback-composer`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/send-feedback.en.md:22-27 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:429-439. Blank feedback cannot be sent, but a substantive message enables Send.

Harness: [`qa/exploratory/cockpit-feedback-composer/journey.mjs`](../../../qa/exploratory/cockpit-feedback-composer/journey.mjs)
