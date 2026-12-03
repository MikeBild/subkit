# cockpit-browser-language-survives-reload

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/api/workspace-schemas.ts:23-27  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use the Cockpit workspace settings and confirm the saved state from a separate HTTP read.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-language-name-controls`

**Then (acceptance criteria):**

1. apps/engine/src/api/workspace-schemas.ts:23-27; apps/cockpit/src/app/shell.tsx:453-462. The account menu changes the browser language independently of workspace language.

Harness: [`qa/exploratory/cockpit-language-name-controls/journey.mjs`](../../../qa/exploratory/cockpit-language-name-controls/journey.mjs)
