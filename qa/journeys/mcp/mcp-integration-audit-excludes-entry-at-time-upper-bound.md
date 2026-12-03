# mcp-integration-audit-excludes-entry-at-time-upper-bound

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A UTC audit upper bound excludes the event exactly at that timestamp, and includes it when the bound advances.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A UTC audit upper bound excludes the event exactly at that timestamp, and includes it when the bound advances.

Harness: [`qa/exploratory/mcp-integration-audit/journey.mjs`](../../../qa/exploratory/mcp-integration-audit/journey.mjs)
