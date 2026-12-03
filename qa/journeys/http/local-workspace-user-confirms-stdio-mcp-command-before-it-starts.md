# local-workspace-user-confirms-stdio-mcp-command-before-it-starts

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Add a local MCP server by command in the local workspace and use its tool, without SubKit starting anything before I confirmed the exact command.  
**Who:** Desktop user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** POST /v1/connectors (mcp, transport stdio, the env-dump fixture); POST /v1/connectors/{id}/mcp/inspect before the confirmation; read the command shown for confirmation; POST /v1/connectors/{id}/mcp/confirm-command {command_hash}; run a saved workflow that calls the fixture tool env_dump.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-local-workspace-user-confirms-stdio-mcp-command-before-it-starts`

**Then (acceptance criteria):**

1. SubKit starts a command only after a person has confirmed it." "The confirmation dialog shows the full command: program, arguments, names of the environment variables and working folder." "The program does not inherit the engine's environment. Engine secrets such as MASTER_KEY or DATABASE_URL stay hidden from it. It receives only: PATH and HOME ... the environment variables you entered in the connector

Harness: [`qa/lib/stdio-journey.mjs`](../../../qa/lib/stdio-journey.mjs)
