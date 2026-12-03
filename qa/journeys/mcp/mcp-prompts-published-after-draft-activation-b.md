# mcp-prompts-published-after-draft-activation-b

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find a saved draft in the picker only after promoting it to active  
**Who:** Prompt catalog user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Find a saved draft in the picker only after promoting it to active  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-prompt-selection-b`

**Then (acceptance criteria):**

1. A draft is absent from the prompt picker until activated

Harness: [`qa/exploratory/mcp-prompt-selection-b/journey.mjs`](../../../qa/exploratory/mcp-prompt-selection-b/journey.mjs)
