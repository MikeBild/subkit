# cockpit-browser-language-survives-reload

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/api/workspace-schemas.ts:23-27  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use the Cockpit workspace settings and confirm the saved state from a separate HTTP read.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-language-name-controls`

**Then (acceptance criteria):**

1. packages/ui/contract/TARGET.md Header; apps/cockpit/src/app/shell.tsx SettingsButton. Settings is an icon-only gear: its accessible name changes from Settings to Einstellungen and survives reload after selecting German in the account menu. The live document language is en before selection and de after reload; both readings are recorded separately from the unchanged workspace language.

Harness: [`qa/exploratory/cockpit-language-name-controls/journey.mjs`](../../../qa/exploratory/cockpit-language-name-controls/journey.mjs)
