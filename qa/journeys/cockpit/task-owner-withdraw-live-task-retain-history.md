# task-owner-withdraw-live-task-retain-history

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Laufende Aufgabe zurückziehen und Historie bewahren  
**Who:** Mitglied und separater Human-Reviewer  
**Given:** Deterministischer Offline-Anbieter, keine gebundene externe Aktion. Ablauf durch Zeitlimit und Freigabe/Ablehnung eines zurückgehaltenen Schreibvorgangs wurden nicht geprüft.  
**When:** Aufgabe während running im Cockpit löschen, getrennt als Admin neu öffnen und API prüfen.  
**Read back through:** Signierter Cockpit-Release und öffentliche HTTP-Lesung  
**Status:** automated · suite `task-personas`

**Then (acceptance criteria):**

1. Archiviert und nicht mehr in der aktiven Liste, offene Ausführung beendet, Originalhistorie bleibt lesbar.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
