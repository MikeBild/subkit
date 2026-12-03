# second-admin-confirms-stdio-mcp-command-on-multi-user-engine

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Let a colleague confirm the local MCP command I entered on our shared engine, so nobody runs a command alone.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Admin A enters a stdio MCP connector while connectors.mcp.stdio is auto and calls it; sets connectors.mcp.stdio=on; A, then a member, POST /v1/connectors/{id}/mcp/confirm-command {command_hash}; admin B confirms; A calls it (POST /v1/connectors/{id}/mcp/inspect).  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-second-admin-confirms-stdio-mcp-command-on-multi-user-engine`

**Then (acceptance criteria):**

1. Confirmation needs the permission connectors:confirm_local_command. By default only the owner and admin roles have it." "The person who entered or changed the command cannot confirm it themselves." "auto turns stdio on in the Desktop local workspace and off elsewhere. on turns it on for an engine on your computer

Harness: [`qa/lib/stdio-journey.mjs`](../../../qa/lib/stdio-journey.mjs)
