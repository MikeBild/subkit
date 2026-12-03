# recovered-paused-schedule-stays-inert-across-real-due-minute

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pausierten Zeitplan über einen echten Fälligkeitstermin wiederherstellen  
**Who:** Workspace-Mitglied und Betreiber  
**Given:** Signierter Linux-Release, zwei isolierte Projekte. Mitglied lädt reale Datei und übergibt ihren Text an den Workflow. Kein externer Versand und kein Resume geprüft.  
**When:** Wiederhergestellten Zeitplan und Verlauf vor und nach der UTC-Fälligkeitsminute separat abfragen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Dieselbe Zeitplan-ID bleibt pausiert. Nach Erreichen der fälligen Minute erscheint keine geplante Ausführung.

Harness: [`qa/exploratory/self-host-recovery/run.sh`](../../../qa/exploratory/self-host-recovery/run.sh)
