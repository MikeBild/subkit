# mcp-answer-retention-question

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aufbewahrungsfrist anhand einer Wissensquelle ermitteln  
**Who:** Wissensnutzer und Workflow-Prüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Wissen nach der Aufbewahrungsregel durchsuchen und Originalquelle lesen.  
**Read back through:** HTTP MCP mit unabhängiger HTTP- oder CLI-Lesung  
**Status:** automated · suite `mcp-business`

**Then (acceptance criteria):**

1. A search for the retention rule returns the fixture source and text supporting the answer of 37 days.

Harness: [`qa/mcp/business-reads.mjs`](../../../qa/mcp/business-reads.mjs)
