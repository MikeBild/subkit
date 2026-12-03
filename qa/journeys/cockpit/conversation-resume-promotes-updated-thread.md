# conversation-resume-promotes-updated-thread

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fortgesetztes Gespräch nach Aktualität wiederfinden  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Altes Gespräch fortsetzen, neu anmelden und Reihenfolge in Cockpit und API prüfen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** automated · suite `conversation-workspace`

**Then (acceptance criteria):**

1. Beide Beiträge bleiben erhalten und das fortgesetzte Gespräch steht vor dem älteren inaktiven Eintrag.

Harness: [`qa/exploratory/conversation-workspace/journey.mjs`](../../../qa/exploratory/conversation-workspace/journey.mjs)
