# notification-settings-reject-empty-working-days

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ungültigen Zeitplan ohne Arbeitstage abweisen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Alle Tage entfernen, speichern und Einstellungen unabhängig erneut laden.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `quiet-hours`

**Then (acceptance criteria):**

1. Das Formular lehnt null Tage ab, ohne den gespeicherten Zeitplan zu überschreiben.

Harness: [`qa/quiet-hours/journey.mjs`](../../../qa/quiet-hours/journey.mjs)
