# cockpit-feedback-removes-only-selected-attachment

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/send-feedback.en.md:24-27 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:309-329. Removing one file keeps the other selected file and the message.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Exercise the feedback composer and independently check that no inbox record was sent.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-feedback-composer`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/send-feedback.en.md:24-27 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:309-329. Removing one file keeps the other selected file and the message.

Harness: [`qa/exploratory/cockpit-feedback-composer/journey.mjs`](../../../qa/exploratory/cockpit-feedback-composer/journey.mjs)
