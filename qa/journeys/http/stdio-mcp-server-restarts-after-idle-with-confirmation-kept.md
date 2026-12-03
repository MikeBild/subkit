# stdio-mcp-server-restarts-after-idle-with-confirmation-kept

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use my confirmed local MCP server again after a pause without confirming it a second time.  
**Who:** Desktop user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Confirm a stdio MCP connector, run a saved workflow that calls its env_dump tool, wait past the idle time (PUT /v1/settings/connectors.mcp.stdio_limits.idle_timeout_ms 10000, its minimum), run the workflow again.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-stdio-mcp-server-restarts-after-idle-with-confirmation-kept`

**Then (acceptance criteria):**

1. SubKit starts a program on first use and stops it after a period without requests." The confirmation is removed only by "Every change to command, arguments, environment or working folder", so a restart after idle needs none.

Harness: [`qa/lib/stdio-journey.mjs`](../../../qa/lib/stdio-journey.mjs)
