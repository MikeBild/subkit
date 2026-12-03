# mcp-prompt-stable-name-reopens-after-http-skill-title-edit

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After an HTTP rename, reopen the same MCP prompt name and see the updated title without losing its body.  
**Who:** MCP catalog user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** After an HTTP rename, reopen the same MCP prompt name and see the updated title without losing its body.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-prompts-resources-b`

**Then (acceptance criteria):**

1. An HTTP title edit refreshes the prompt picker and the same stable name returns the new title without changing the messages.

Harness: [`qa/exploratory/mcp-prompts-resources-b/journey.mjs`](../../../qa/exploratory/mcp-prompts-resources-b/journey.mjs)
