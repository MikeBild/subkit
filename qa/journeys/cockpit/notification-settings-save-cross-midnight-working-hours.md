# notification-settings-save-cross-midnight-working-hours

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Arbeitszeiten über Mitternacht speichern  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Dienstag und Samstag mit einer Arbeitszeit von 22:15 bis 06:30 speichern und neu öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `quiet-hours`

**Then (acceptance criteria):**

1. Zeiten, Tage, Zeitzone und gewählte Einstellung für kritische Hinweise bleiben gespeichert.

Harness: [`qa/quiet-hours/journey.mjs`](../../../qa/quiet-hours/journey.mjs)
