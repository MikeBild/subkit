# mcp-prompts-without-examples-keeps-single-user-turn-b

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open a skill without examples as a one-message prompt  
**Who:** Prompt catalog user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open a skill without examples as a one-message prompt  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-prompt-selection-b`

**Then (acceptance criteria):**

1. A saved skill without examples opens as only the original user message

Harness: [`qa/exploratory/mcp-prompt-selection-b/journey.mjs`](../../../qa/exploratory/mcp-prompt-selection-b/journey.mjs)
