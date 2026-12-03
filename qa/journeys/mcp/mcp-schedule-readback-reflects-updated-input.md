# mcp-schedule-readback-reflects-updated-input

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An HTTP update replaces saved schedule input and the connected MCP session shows it without a cadence or timezone change.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-integration-maintenance`

**Then (acceptance criteria):**

1. An HTTP update replaces saved schedule input and the connected MCP session shows it without a cadence or timezone change.

Harness: [`qa/exploratory/mcp-integration-maintenance/journey.mjs`](../../../qa/exploratory/mcp-integration-maintenance/journey.mjs)
