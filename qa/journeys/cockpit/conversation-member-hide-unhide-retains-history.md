# conversation-member-hide-unhide-retains-history

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gespräch ausblenden und wieder sichtbar machen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Gespräch ausblenden, in Cockpit unter Show hidden öffnen und wieder sichtbar machen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** automated · suite `conversation-workspace`

**Then (acceptance criteria):**

1. Original-ID und identische Nachrichten bleiben erhalten; der Eintrag kehrt in die sichtbare Historie zurück.

Harness: [`qa/exploratory/conversation-workspace/journey.mjs`](../../../qa/exploratory/conversation-workspace/journey.mjs)
