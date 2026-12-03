# mcp-prompts-page-boundary-without-gaps-b

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Continue through the MCP prompts page boundary without missing or repeating a selection  
**Who:** Prompt catalog user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Continue through the MCP prompts page boundary without missing or repeating a selection  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-prompt-selection-b`

**Then (acceptance criteria):**

1. Following the issued cursor lists all the synthetic prompts once across a 100-item boundary

Harness: [`qa/exploratory/mcp-prompt-selection-b/journey.mjs`](../../../qa/exploratory/mcp-prompt-selection-b/journey.mjs)
