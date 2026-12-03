# package-portable-parent-executes-target-local-child

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verknüpften Workflow samt Kind und Connector getrennt im Ziel betreiben  
**Who:** Workflow-Operator  
**Given:** Zwei isolierte Engines mit getrennten Datenbanken und lokalen GET-Empfängern. Der importierte Connector wurde im Ziel konfiguriert. Keine Zugangsdaten und keine externe Wirkung.  
**When:** Nur Eltern-Workflow in die Exportkategorie legen, Paket importieren, Ziel-Connector konfigurieren, Kind und Elternversion jeweils prüfen und beide Engines unabhängig ausführen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Export enthält die indirekten Abhängigkeiten. Ziel-Elternworkflow verwendet erst nach Freigabe sein eigenes Kind und dessen Connector. Die Quelle bleibt unabhängig ausführbar.

Harness: [`qa/exploratory/package-credential-handoff/linked.mjs`](../../../qa/exploratory/package-credential-handoff/linked.mjs)
