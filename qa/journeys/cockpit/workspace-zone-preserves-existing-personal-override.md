# workspace-zone-preserves-existing-personal-override

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Persönliche Zeitzone nach Workspace-Änderung behalten  
**Who:** Workspace-Administrator und Mitglieder  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Mitglied wählt Tokyo, Admin ändert Workspace auf Los Angeles. Mitglied meldet sich frisch an und prüft die persönliche Arbeitszeit.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `workspace-preferences`

**Then (acceptance criteria):**

1. Die explizite persönliche Zeitzone bleibt Tokyo und steuert weiterhin die Arbeitszeit.

Harness: [`qa/exploratory/workspace-preferences/journey.mjs`](../../../qa/exploratory/workspace-preferences/journey.mjs)
