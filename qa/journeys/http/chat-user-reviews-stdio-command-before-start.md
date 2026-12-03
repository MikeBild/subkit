# chat-user-reviews-stdio-command-before-start

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Set up a local MCP server in chat and decide when its command may first run.  
**Who:** Desktop user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Ask chat to add the fixture, reopen the conversation, then answer its command question as the owner.  
**Read back through:** Conversation HTTP API on the local workspace Engine  
**Status:** automated · suite `launcher-chat-user-reviews-stdio-command-before-start`

**Then (acceptance criteria):**

1. SubKit starts a command only after a person has confirmed it. The chat and the Cockpit may enter a command, but they do not start it.

Harness: [`qa/exploratory/chat-user-reviews-stdio-command-before-start/journey.mjs`](../../../qa/exploratory/chat-user-reviews-stdio-command-before-start/journey.mjs)
