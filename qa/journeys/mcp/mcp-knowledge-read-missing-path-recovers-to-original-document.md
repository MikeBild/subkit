# mcp-knowledge-read-missing-path-recovers-to-original-document

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from an unknown bundle path without changing the existing documents.  
**Who:** Knowledge reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Recover from an unknown bundle path without changing the existing documents.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-knowledge-reader-b`

**Then (acceptance criteria):**

1. An unknown path returns path_not_found with recovery guidance, and a valid path returns the same saved document as independent HTTP.

Harness: [`qa/exploratory/mcp-knowledge-reader-b/journey.mjs`](../../../qa/exploratory/mcp-knowledge-reader-b/journey.mjs)
