# mcp-operator-invoke-and-verify-execution

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Run a workflow from MCP and verify the resulting execution across interfaces  
**Who:** MCP operator  
**Given:** Synthetic user-owned credential and isolated tenant with the documented admin-mode override. Default product-mode discovery does not expose the same tools.  
**When:** Invoke the published synthetic transform via MCP. Discover exactly one new execution and independently confirm matching execution and workflow IDs and succeeded state over MCP and HTTP.  
**Read back through:** Released MCP and public HTTP  
**Status:** automated, known to fail · suite `launcher-qa14499-mcp` · One MCP run_workflow call on the published synthetic transform creates no execution. The independent HTTP read of the workflow shows its version current with an approved dev execution authority that is ready for a new run, yet run_workflow (workflow qa14499-synthetic-transform, environment dev) from the admin-mode operator (credential scope mcp:admin) answers status needs_confirm with reason class guard, rule write_gate, and approval_url null, so no person can even allow the run; list_executions over MCP and GET /v1/executions?workflow_id= over HTTP show no new execution. The same answer comes in product mode and for the workflow's own publisher. The documentation says run_workflow starts a saved workflow and a short run answers right away (apps/engine/src/http/reference/mcp-clients.en.md, "Read, run, write"), and the same version runs to succeeded through POST /v1/executions with that authority. Observed on main@d516cf459 with the release v14.19.0-main.d516cf459244.

**Then (acceptance criteria):**

1. One MCP call creates exactly one successful execution of the selected workflow. MCP and HTTP return the same execution and workflow IDs.

Harness: [`qa/mcp/qa14499/journey.mjs`](../../../qa/mcp/qa14499/journey.mjs)
