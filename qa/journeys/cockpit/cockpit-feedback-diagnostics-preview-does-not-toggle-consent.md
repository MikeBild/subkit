# cockpit-feedback-diagnostics-preview-does-not-toggle-consent

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/send-feedback.en.md:25-26,35-44 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:359-383. Viewing diagnostics while opt-out is selected does not opt the user back in.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Exercise the feedback composer and independently check that no inbox record was sent.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-feedback-composer`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/send-feedback.en.md:25-26,35-44 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:359-383. Viewing diagnostics while opt-out is selected does not opt the user back in.

Harness: [`qa/exploratory/cockpit-feedback-composer/journey.mjs`](../../../qa/exploratory/cockpit-feedback-composer/journey.mjs)
