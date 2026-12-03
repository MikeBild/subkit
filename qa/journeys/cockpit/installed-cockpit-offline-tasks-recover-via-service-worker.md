# installed-cockpit-offline-tasks-recover-via-service-worker

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Offline-Aufgabenansicht über Erneut versuchen wiederherstellen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Gateway unterbrechen, Aufgaben im Service-Worker-Scope öffnen, Verbindung zurückbringen und Erneut versuchen wählen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `installed-cockpit-positive`

**Then (acceptance criteria):**

1. Offline erscheint eine Rückkehrmöglichkeit. Nach Wiederverbindung öffnet dieselbe Aufgabenansicht, ohne neue Einträge oder Läufe anzulegen.

Harness: [`qa/exploratory/installed-cockpit-positive/journey.mjs`](../../../qa/exploratory/installed-cockpit-positive/journey.mjs)
