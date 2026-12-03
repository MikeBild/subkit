# knowledge-cockpit-restore-publishes-earlier-rule-to-fresh-member-search

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Frühere Richtlinie wiederherstellen und als Mitglied finden  
**Who:** Wissenskurator und Mitglied  
**Given:** Signierte Engine, zwei getrennte Cockpit-Sitzungen und unabhängige Mitgliedsabfragen. Kein separat ausgelöster Index-Neuaufbau.  
**When:** Als Kurator frühere Version im Cockpit wiederherstellen. Als Mitglied frisch anmelden und Versionsstand und Suche prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die frühere Regel wird wieder aktuell, die ersetzte Version bleibt in der Historie und die Vergleichsquelle unverändert auffindbar.

Harness: [`qa/exploratory/knowledge-restore-handoff/journey.mjs`](../../../qa/exploratory/knowledge-restore-handoff/journey.mjs)
