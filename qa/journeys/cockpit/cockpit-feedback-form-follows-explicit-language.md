# cockpit-feedback-form-follows-explicit-language

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/routes/feedback.ts:132-134 and oauth/ui.ts:102-111,143-145. The feedback form renders with the explicit locale cookie.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Set a preference in Cockpit and open the server-rendered feedback form.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-feedback-preferences`

**Then (acceptance criteria):**

1. apps/engine/src/http/routes/feedback.ts:132-134 and oauth/ui.ts:102-111,143-145. The feedback form renders with the explicit locale cookie.

Harness: [`qa/exploratory/cockpit-feedback-preferences/journey.mjs`](../../../qa/exploratory/cockpit-feedback-preferences/journey.mjs)
