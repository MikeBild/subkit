# conversation-member-rename-find-same-thread

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Umbenanntes Gespräch suchen und wieder öffnen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Umbenennen, nach altem und neuem Titel suchen, neu anmelden und fortsetzen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** automated · suite `conversation-workspace`

**Then (acceptance criteria):**

1. Neuer Titel findet dieselbe ID und erhält frühere Beiträge.

Harness: [`qa/exploratory/conversation-workspace/journey.mjs`](../../../qa/exploratory/conversation-workspace/journey.mjs)
