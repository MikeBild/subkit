# mcp-prompts-newest-active-order-b

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Choose the newest saved prompt first  
**Who:** Prompt catalog user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Choose the newest saved prompt first  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-prompt-selection-b`

**Then (acceptance criteria):**

1. The newer active prompt comes before the older active prompt

Harness: [`qa/exploratory/mcp-prompt-selection-b/journey.mjs`](../../../qa/exploratory/mcp-prompt-selection-b/journey.mjs)
