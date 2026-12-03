# mcp-inspect-schedule-authority-without-granting-or-starting

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Inspect schedule readiness without granting or starting anything  
**Who:** Integration administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the scheduler approval state without granting authority or starting an execution.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-integration-inventory`

**Then (acceptance criteria):**

1. A never-activated workflow schedule is not ready and reports activation_required. Inspecting it changes no schedule row and starts no execution.

Harness: [`qa/exploratory/mcp-integration-inventory/journey.mjs`](../../../qa/exploratory/mcp-integration-inventory/journey.mjs)
