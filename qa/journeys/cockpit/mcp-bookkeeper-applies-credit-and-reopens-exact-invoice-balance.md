# mcp-bookkeeper-applies-credit-and-reopens-exact-invoice-balance

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gutschrift über einen entfernten MCP-Connector buchen und Saldo erneut lesen  
**Who:** Buchhaltung im Workspace  
**Given:** Signierte Engine und CLI, isolierter Streamable-HTTP-MCP-Dienst, synthetische Rechnungen und eine gewöhnliche Cockpit-Mitgliedssitzung.  
**When:** MCP-Connector speichern und Werkzeuge entdecken. Eine Gutschrift in Cockpit freigeben und den Rechnungsstand in einer neuen Unterhaltung abrufen.  
**Read back through:** Linux CLI, Cockpit und unabhängiges Dienstjournal  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Eine freigegebene Gutschrift von 1250 Cent senkt nur INV-100 auf 2950 Cent. Eine neue Cockpit-Unterhaltung liest denselben Saldo und CM-1.

Harness: [`qa/exploratory/mcp-bookkeeping/journey.mjs`](../../../qa/exploratory/mcp-bookkeeping/journey.mjs)
