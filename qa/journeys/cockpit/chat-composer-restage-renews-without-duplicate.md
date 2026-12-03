# chat-composer-restage-renews-without-duplicate

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Wieder bereitgestellte Datei ohne Duplikat verlängern  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Eine bereits übernommene Datei erneut und nochmals bereitstellen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ausstehende Datei bleibt eindeutig und die Frist wird verlängert.

Harness: [`qa/exploratory/chat-composer-handoff/cases.mjs`](../../../qa/exploratory/chat-composer-handoff/cases.mjs)
