# chat-user-connects-local-service-without-key

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connect a local MCP server in chat and use it without supplying a key.  
**Who:** MCP operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Start an MCP authoring conversation with the local address and poll its turn events.  
**Read back through:** MCP conversation over streamable HTTP, Engine HTTP readback  
**Status:** automated · suite `launcher-chat-user-connects-local-service-without-key`

**Then (acceptance criteria):**

1. You can also ask in the chat: ‘Connect my MCP server on localhost:8931.’ SubKit creates the same connector.

Harness: [`qa/exploratory/chat-user-connects-local-service-without-key/decide.mjs`](../../../qa/exploratory/chat-user-connects-local-service-without-key/decide.mjs)
