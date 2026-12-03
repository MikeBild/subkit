# chat-composer-discover-staged-file-on-focus

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Neu bereitgestellte Datei beim Refokus sehen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Datei für geöffneten Chat bereitstellen und Browser erneut fokussieren.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Composer bietet den neuen Eintrag an und die Datei bleibt unabhängig lesbar.

Harness: [`qa/exploratory/chat-composer-handoff/cases.mjs`](../../../qa/exploratory/chat-composer-handoff/cases.mjs)
