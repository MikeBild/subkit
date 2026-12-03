# mcp-workflow-resource-reopens-committed-steps-and-version

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open the published workflow resource and reconcile its committed definition and version with HTTP.  
**Who:** MCP catalog user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open the published workflow resource and reconcile its committed definition and version with HTTP.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-prompts-resources-b`

**Then (acceptance criteria):**

1. The published workflow resource reopens the committed definition and current version, matching a second HTTP reader.

Harness: [`qa/exploratory/mcp-prompts-resources-b/journey.mjs`](../../../qa/exploratory/mcp-prompts-resources-b/journey.mjs)
