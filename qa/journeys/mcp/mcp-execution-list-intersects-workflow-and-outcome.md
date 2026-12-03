# mcp-execution-list-intersects-workflow-and-outcome

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Constrain inspection to one workflow and one terminal outcome  
**Who:** Workflow operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Constrain inspection to one workflow and one terminal outcome  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-run-readback-b`

**Then (acceptance criteria):**

1. Combining workflow and failure status omits successful runs and failed runs of a different workflow

Harness: [`qa/exploratory/mcp-run-readback-b/journey.mjs`](../../../qa/exploratory/mcp-run-readback-b/journey.mjs)
