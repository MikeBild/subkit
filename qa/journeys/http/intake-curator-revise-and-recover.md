# intake-curator-revise-and-recover

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Inbox-Aufnahme bearbeiten und wiederherstellen  
**Who:** Mitglied und Kurator  
**Given:** Erfassung über reale Release-HTTP-API. Die verwaltete Browser-Richtlinie blockierte die Clipper-Erweiterung.  
**When:** Erfassten Text korrigieren, verwerfen und wiederherstellen.  
**Read back through:** Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Korrektur und Original bleiben getrennt lesbar. Wiederherstellung lässt die Aufnahme außerhalb der Wissenssuche.

Harness: [`qa/exploratory/clipper/journey.mjs`](../../../qa/exploratory/clipper/journey.mjs)
