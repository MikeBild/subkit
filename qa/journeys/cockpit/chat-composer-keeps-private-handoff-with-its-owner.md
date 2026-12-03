# chat-composer-keeps-private-handoff-with-its-owner

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einen wartenden Chat-Anhang privat halten und selbst übernehmen  
**Who:** Workspace member  
**Given:** Two synthetic members with isolated browser sessions and separate keys, signed release container and exact bytes through the public API.  
**When:** Stage a pending handoff, reopen chat as a different member, attempt removal and handoff, and then claim it as its owner.  
**Read back through:** Cockpit chat composer, documented HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The other member sees no pending item and both mutations are refused. The owner still claims the exact file.

Harness: [`qa/exploratory/chat-composer-handoff/cases.mjs`](../../../qa/exploratory/chat-composer-handoff/cases.mjs)
