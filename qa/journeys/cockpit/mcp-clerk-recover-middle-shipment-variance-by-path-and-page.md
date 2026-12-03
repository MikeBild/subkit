# mcp-clerk-recover-middle-shipment-variance-by-path-and-page

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ausgelagerte Sendungsabweichung mit exakter Geschäftsreferenz und Betrag ermitteln  
**Who:** Versand-Sachbearbeitung  
**Given:** Signierter Linux-Engine v12.1.6, synthetische Accounts und unabhängige lokale Sendungs-/CSV-Referenzdaten. MCP Streamable HTTP, HTTP-Rücklesung und echtes Cockpit.  
**When:** Autorisierter MCP-Workflow-Lauf, Raw-Referenz übernehmen und die Listenabschnitte mit den gelieferten Offsets lesen.  
**Read back through:** Authentifiziertes MCP, ausgeliefertes HTTP und Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Über Pfad und Paginierung findet die Sachbearbeiterin die Abweichung hinter der ersten Vorschau. Referenz und Betrag stimmen mit den unabhängigen Referenzdaten überein.

Harness: [`qa/mcp-results/journey.mjs`](../../../qa/mcp-results/journey.mjs)
