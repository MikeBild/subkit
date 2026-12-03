# mcp-trace-connector-creation

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ersteller eines Connectors im Audit nachvollziehen  
**Who:** Wissensnutzer und Workflow-Prüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Nach Connector-Erstellung filtern und Ereignisdetail unabhängig abrufen.  
**Read back through:** HTTP MCP mit unabhängiger HTTP- oder CLI-Lesung  
**Status:** automated · suite `mcp-business`

**Then (acceptance criteria):**

1. Filter the audit trail for the exact connector creation and verify its actor and target by independent audit detail read.

Harness: [`qa/mcp/business-reads.mjs`](../../../qa/mcp/business-reads.mjs)
