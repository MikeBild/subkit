# task-edit-preserves-cosmetic-grant-and-replaces-material-run

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Dauerfreigabe nur nach inhaltlicher Änderung neu beurteilen  
**Who:** Neues Workspace-Mitglied und Administrator  
**Given:** Signierte v12.1.6, Managed Linux und Chromium. Synthetisches Loopback-Modell und unabhängiger, lesender Test-Empfänger. Der obere Stop wiederholt den bekannten Abbruch nur als Vergleich.  
**When:** Bei offener Aufgabe mit genehmigtem Zeitplan Titel und danach Arbeitsziel im Cockpit ändern. Neu manuell starten und den Test-Empfang prüfen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Umbenennen erhält den laufenden Versuch und die Dauerfreigabe. Eine Änderung des Arbeitsziels beendet beide. Ein ausdrücklich manuell gestarteter neuer Versuch verwendet die neue Revision.

Harness: [`qa/exploratory/task-provider-review/stop-edit.mjs`](../../../qa/exploratory/task-provider-review/stop-edit.mjs)
