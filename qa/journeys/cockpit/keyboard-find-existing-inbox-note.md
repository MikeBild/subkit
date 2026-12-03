# keyboard-find-existing-inbox-note

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Vorhandene Inbox-Notiz per Tastatur öffnen  
**Who:** Tastatur-Nutzer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Nur per Tastatur Inbox und Kategorie öffnen und fokussierten Eintrag aktivieren.  
**Read back through:** Cockpit und HTTP  
**Status:** automated · suite `keyboard-cockpit`

**Then (acceptance criteria):**

1. Die gewünschte Notiz ist erreichbar und ihre ID entspricht dem öffentlichen Readback.

Harness: [`qa/exploratory/keyboard-cockpit/cases.mjs`](../../../qa/exploratory/keyboard-cockpit/cases.mjs)
