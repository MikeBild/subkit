# stdio-mcp-command-change-needs-new-confirmation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Change a confirmed local MCP command and be sure SubKit runs the changed command only after it was confirmed again.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Confirm a stdio MCP connector and call it (POST /v1/connectors/{id}/mcp/inspect); then change, one after the other, its args, env, cwd and command (PATCH /v1/connectors/{id}); after each change test the connection, try the immediately preceding hash, then confirm the new hash and test the command again.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-stdio-mcp-command-change-needs-new-confirmation`

**Then (acceptance criteria):**

1. Every change to command, arguments, environment or working folder removes the confirmation. SubKit then asks again." Troubleshooting: "mcp_local_command_unconfirmed: Nobody has confirmed the command yet, or it changed after the confirmation.

Harness: [`qa/lib/stdio-journey.mjs`](../../../qa/lib/stdio-journey.mjs)
