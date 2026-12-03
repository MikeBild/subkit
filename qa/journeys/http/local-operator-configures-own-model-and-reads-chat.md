# local-operator-configures-own-model-and-reads-chat

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Configure an owned local model server and reopen its chat response  
**Who:** Local workspace operator  
**Given:** Signed v12.1.6 Local Workspace Engine on managed Linux with disposable fixtures. Desktop GUI and macOS integration are outside scope.  
**When:** Configure a disposable synthetic model server through the local launcher AI-access route, send a marked conversation message, then open the persisted transcript from a fresh local session.  
**Read back through:** Released Launcher and HTTP API on managed Linux  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A tool-capable loopback model accepts a real chat request, the chat returns its response, and a fresh local session can read it.

Harness: [`qa/local-workspace-move/operator.mjs`](../../../qa/local-workspace-move/operator.mjs)
