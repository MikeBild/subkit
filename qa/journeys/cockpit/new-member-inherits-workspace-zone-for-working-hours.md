# new-member-inherits-workspace-zone-for-working-hours

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Workspace-Zeitzone bei neuem Mitglied ohne eigene Vorgabe anwenden  
**Who:** Workspace-Administrator und Mitglieder  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Nach Admin-Speicherung ein neues Mitglied anmelden, Einstellungen und Arbeitsfenster prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `workspace-preferences`

**Then (acceptance criteria):**

1. Ohne persönliche Vorgabe gilt Los Angeles unabhängig von der Browserzone.

Harness: [`qa/exploratory/workspace-preferences/journey.mjs`](../../../qa/exploratory/workspace-preferences/journey.mjs)
