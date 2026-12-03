# chat-composer-claim-only-selected-files

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nur gewünschte Dateien in das Gespräch übernehmen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Zwei aus drei bereitgestellten Dateien dokumentiert übernehmen und Gespräch frisch öffnen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Genau die gewählten Dateien wechseln zum Gespräch; dritte bleibt im Composer.

Harness: [`qa/exploratory/chat-composer-handoff/cases.mjs`](../../../qa/exploratory/chat-composer-handoff/cases.mjs)
