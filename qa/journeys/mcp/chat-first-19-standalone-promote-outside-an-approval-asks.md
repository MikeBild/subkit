# chat-first-19-standalone-promote-outside-an-approval-asks

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A promote_connector call outside a final run still asks for a confirmation  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A public connector in test, no open final-run card, an MCP client with a personal key.  
**When:** Call promote_connector over MCP, then confirm the request in the Cockpit.  
**Read back through:** MCP, Cockpit and independent HTTP readback  
**Status:** automated · suite `launcher-qa14502-mcp`

**Then (acceptance criteria):**

1. The MCP response says that a confirmation is required and contains an approval link
2. Before the confirmation the connector exists only in test
3. After one confirmation in the Cockpit the connector exists in production, and the audit records the person who confirmed

Harness: [`qa/mcp/qa14502/cases.mjs`](../../../qa/mcp/qa14502/cases.mjs)
