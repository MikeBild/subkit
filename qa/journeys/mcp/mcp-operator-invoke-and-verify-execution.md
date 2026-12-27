# mcp-operator-invoke-and-verify-execution

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Run a workflow from MCP and verify the resulting execution across interfaces  
**Who:** MCP operator  
**Given:** Synthetic user-owned credential and isolated tenant with the documented admin-mode override. Default product-mode discovery does not expose the same tools.  
**When:** Invoke the published synthetic transform via MCP. Discover exactly one new execution and independently confirm matching execution and workflow IDs and succeeded state over MCP and HTTP.  
**Read back through:** Released MCP and public HTTP  
**Status:** automated, known to fail · suite `launcher-qa14499-mcp` · One MCP run_workflow call on the published synthetic transform creates no execution. The independent HTTP read of the workflow shows its version current with an approved dev execution authority that is ready for a new run, yet run_workflow (workflow qa14499-synthetic-transform, environment dev) from the admin-mode operator (credential scope mcp:admin) answers status needs_confirm with reason class guard, rule write_gate, scope builtin, an approval link and a tool_call_id, instead of starting the run; list_executions over MCP and GET /v1/executions?workflow_id= over HTTP show no new execution. The transform writes nothing and its version holds an approved authority. The documentation says run_workflow starts a saved workflow and a short run answers right away, and that only a write asks a person unless a valid approval of the workflow covers it (apps/engine/src/http/reference/mcp-clients.en.md, "Read, run, write"). Observed on main@ec3e98f2f after the harness waited for server.public_base_url to become active (local release v14.19.0-main.e05220dea627).

**Then (acceptance criteria):**

1. One MCP call creates exactly one successful execution of the selected workflow. MCP and HTTP return the same execution and workflow IDs.

Harness: [`qa/mcp/qa14499/journey.mjs`](../../../qa/mcp/qa14499/journey.mjs)
