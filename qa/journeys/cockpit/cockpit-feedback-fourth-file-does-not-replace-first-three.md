# cockpit-feedback-fourth-file-does-not-replace-first-three

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/send-feedback.en.md:23-26 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:184-202. The three-file client limit leaves the first three files intact and reports the rejected fourth.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Exercise the feedback composer and independently check that no inbox record was sent.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-feedback-composer`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/send-feedback.en.md:23-26 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:184-202. The three-file client limit leaves the first three files intact and reports the rejected fourth.

Harness: [`qa/exploratory/cockpit-feedback-composer/journey.mjs`](../../../qa/exploratory/cockpit-feedback-composer/journey.mjs)
