# mcp-prompt-expands-localized-skill-body-and-ordered-example-turns

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the selected MCP prompt and verify its localized body and ordered example turns against saved skill content.  
**Who:** MCP catalog user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the selected MCP prompt and verify its localized body and ordered example turns against saved skill content.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-prompts-resources-b`

**Then (acceptance criteria):**

1. The listed prompt expands the saved localized body as a user turn followed by each stored example as an assistant turn.

Harness: [`qa/exploratory/mcp-prompts-resources-b/journey.mjs`](../../../qa/exploratory/mcp-prompts-resources-b/journey.mjs)
