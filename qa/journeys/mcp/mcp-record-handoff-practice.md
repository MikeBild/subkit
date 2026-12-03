# mcp-record-handoff-practice

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Weitere Beobachtung derselben Übergabepraxis hinzufügen  
**Who:** Wissensnutzer und Workflow-Prüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Zwei unabhängige MCP-Sitzungen erfassen die Praxis; CLI liest die Inbox.  
**Read back through:** HTTP MCP mit unabhängiger HTTP- oder CLI-Lesung  
**Status:** automated · suite `mcp-business`

**Then (acceptance criteria):**

1. Capture a handoff practice in Intake, attach a second observation to the same item, and find the item in a fresh CLI process.

Harness: [`qa/mcp/business-reads.mjs`](../../../qa/mcp/business-reads.mjs)
