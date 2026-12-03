# mcp-prompts-list-excludes-archived-skill-and-keeps-active-sibling

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** List active skills as resources in the MCP prompt picker and exclude an archived skill.  
**Who:** MCP catalog user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** List active skills as resources in the MCP prompt picker and exclude an archived skill.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-prompts-resources-b`

**Then (acceptance criteria):**

1. The MCP picker lists an active skill prompt and does not offer its archived sibling.

Harness: [`qa/exploratory/mcp-prompts-resources-b/journey.mjs`](../../../qa/exploratory/mcp-prompts-resources-b/journey.mjs)
