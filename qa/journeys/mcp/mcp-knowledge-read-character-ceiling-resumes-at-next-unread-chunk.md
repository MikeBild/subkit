# mcp-knowledge-read-character-ceiling-resumes-at-next-unread-chunk

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Resume a character-bounded page at its first omitted chunk without losing text.  
**Who:** Knowledge reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Resume a character-bounded page at its first omitted chunk without losing text.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-knowledge-reader-b`

**Then (acceptance criteria):**

1. A character-limited page advances by its actual length, not by the maximum row count, and the next page starts with the first omitted text.

Harness: [`qa/exploratory/mcp-knowledge-reader-b/journey.mjs`](../../../qa/exploratory/mcp-knowledge-reader-b/journey.mjs)
