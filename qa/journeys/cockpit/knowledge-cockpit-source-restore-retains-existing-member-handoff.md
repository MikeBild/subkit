# knowledge-cockpit-source-restore-retains-existing-member-handoff

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Bestehende Gesprächsübergabe nach Wiederherstellung der Quelle öffnen  
**Who:** Wissenskurator und Mitglied  
**Given:** Signierte Engine, zwei getrennte Cockpit-Sitzungen und unabhängige Mitgliedsabfragen. Kein separat ausgelöster Index-Neuaufbau.  
**When:** Nach Wiederherstellung als separates Mitglied den Usage-Link öffnen und gespeicherte Beiträge unabhängig vergleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Usage führt weiter zum ursprünglich verknüpften Gespräch und schließt das Vergleichsgespräch aus. Gespeicherte Beiträge bleiben unverändert.

Harness: [`qa/exploratory/knowledge-restore-handoff/journey.mjs`](../../../qa/exploratory/knowledge-restore-handoff/journey.mjs)
