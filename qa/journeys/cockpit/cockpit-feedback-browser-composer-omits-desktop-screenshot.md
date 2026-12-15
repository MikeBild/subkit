# cockpit-feedback-browser-composer-omits-desktop-screenshot

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/send-feedback.en.md:59-65 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:243,330-349. The browser composer exposes file attachments without offering native Desktop screenshot capture.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Exercise the feedback composer and independently check that no inbox record was sent.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-feedback-composer`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/send-feedback.en.md:59-65 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:243,330-349. The browser composer exposes file attachments without offering native Desktop screenshot capture.

Harness: [`qa/exploratory/cockpit-feedback-composer/journey.mjs`](../../../qa/exploratory/cockpit-feedback-composer/journey.mjs)
