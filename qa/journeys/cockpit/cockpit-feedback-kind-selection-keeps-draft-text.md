# cockpit-feedback-kind-selection-keeps-draft-text

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/send-feedback.en.md:20-27 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:257-286. Switching feedback type retains the typed message and changes the prompt.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Exercise the feedback composer and independently check that no inbox record was sent.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-feedback-composer`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/send-feedback.en.md:20-27 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:257-286. Switching feedback type retains the typed message and changes the prompt.

Harness: [`qa/exploratory/cockpit-feedback-composer/journey.mjs`](../../../qa/exploratory/cockpit-feedback-composer/journey.mjs)
