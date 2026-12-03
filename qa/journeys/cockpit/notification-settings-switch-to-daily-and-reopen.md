# notification-settings-switch-to-daily-and-reopen

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Tägliche Benachrichtigungszeit in frischen Sitzungen prüfen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Auf täglich umstellen, 09:17 speichern und zwei frische Sitzungen öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `quiet-hours`

**Then (acceptance criteria):**

1. Beide Sitzungen und die Setup-API lesen den täglichen Modus und exakt 09:17 zurück.

Harness: [`qa/quiet-hours/journey.mjs`](../../../qa/quiet-hours/journey.mjs)
