# mcp-identify-development-connector

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Entwicklungs-Connector eindeutig identifizieren  
**Who:** Wissensnutzer und Workflow-Prüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Connector suchen und Metadaten lesen; separat im Katalog abgleichen.  
**Read back through:** HTTP MCP mit unabhängiger HTTP- oder CLI-Lesung  
**Status:** automated · suite `mcp-business`

**Then (acceptance criteria):**

1. Identify the saved development connector and verify ID, driver and environment without a live probe.

Harness: [`qa/mcp/business-reads.mjs`](../../../qa/mcp/business-reads.mjs)
