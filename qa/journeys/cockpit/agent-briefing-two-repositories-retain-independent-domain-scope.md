# agent-briefing-two-repositories-retain-independent-domain-scope

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Bestätigtes Wissen im passenden Repository-Briefing lesen und dessen Domänen erweitern  
**Who:** Entwickler mit zwei Repositories  
**Given:** Signierte CLI, HTTP MCP und menschliche Cockpit-Bestätigung. Vorschlag über Intake API vorbereitet; native Agent-Oberfläche und Modellgenerierung außerhalb des Versuchs.  
**When:** Eingerichtetes Profil in zwei Repositories nutzen, Intake-Übergabe im Cockpit bestätigen und inventory um supply erweitern.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Vor Bestätigung bleibt der Entwurf unsichtbar. Danach findet inventory die bestätigte Quelle und behält sie nach Erweiterung. Research bleibt getrennt.

Harness: [`qa/exploratory/agent-briefing-readback/journey.mjs`](../../../qa/exploratory/agent-briefing-readback/journey.mjs)
