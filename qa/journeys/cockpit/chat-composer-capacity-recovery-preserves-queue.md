# chat-composer-capacity-recovery-preserves-queue

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Volle Datei-Warteschlange nach Entfernen wieder nutzen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Elfte Datei versuchen, einen der zehn vorhandenen Einträge entfernen, dann wiederholen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Bei voller Liste keine Teiländerung; nach Entfernen nimmt die Liste die neue Datei auf.

Harness: [`qa/exploratory/chat-composer-handoff/cases.mjs`](../../../qa/exploratory/chat-composer-handoff/cases.mjs)
