# notification-settings-keep-attention-visible-during-quiet-hours

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Offene Freigabe während Ruhezeit wiederfinden  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Aktive Ruhezeit und offene Freigabe bei abgeschalteten kritischen Hinweisen prüfen; nach Moduswechsel erneut öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `quiet-hours`

**Then (acceptance criteria):**

1. Die offene Freigabe bleibt unabhängig von der Einstellung mit unveränderter Identität in der Übersicht sichtbar.

Harness: [`qa/quiet-hours/journey.mjs`](../../../qa/quiet-hours/journey.mjs)
