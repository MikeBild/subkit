# engine-http-knowledge-blank-change-note-requires-omission

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A whitespace-only change note is invalid, while omitting the optional note saves the same content update.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A whitespace-only change note is invalid, while omitting the optional note saves the same content update.

Harness: [`qa/exploratory/engine-http-knowledge-document-contract/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-document-contract/journey.mjs)
