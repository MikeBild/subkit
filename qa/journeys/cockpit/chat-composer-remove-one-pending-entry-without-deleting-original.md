# chat-composer-remove-one-pending-entry-without-deleting-original

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nur ausgewählte bereitgestellte Datei entfernen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Einen von zwei ausstehenden Einträgen im Cockpit entfernen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der andere bleibt ausstehend und beide Originaldateien bleiben lesbar.

Harness: [`qa/exploratory/chat-composer-handoff/cases.mjs`](../../../qa/exploratory/chat-composer-handoff/cases.mjs)
