# mcp-prompts-literal-template-markers-b

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep untranslated placeholder-like text that has no supplied argument  
**Who:** Prompt catalog user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Keep untranslated placeholder-like text that has no supplied argument  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-prompt-selection-b`

**Then (acceptance criteria):**

1. Without a supplied argument, a literal marker in instructions remains unchanged

Harness: [`qa/exploratory/mcp-prompt-selection-b/journey.mjs`](../../../qa/exploratory/mcp-prompt-selection-b/journey.mjs)
