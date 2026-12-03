# knowledge-editors-preserve-winning-markdown-on-stale-save

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preserve the winning Markdown edit when two curators save concurrently  
**Who:** Curator  
**Given:** Signed Engine and CLI, isolated Cloud Linux workspace, built-in model mock, synthetic Markdown and separate user identities.  
**When:** Start both saves from the same version and reopen the document using a separate member credential.  
**Read back through:** HTTP with two curator identities and an independent member  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. One save returns 200. The stale save returns 409 conflict. The member sees only the winning edition and its new version.

Harness: [`qa/knowledge-search/journey.mjs`](../../../qa/knowledge-search/journey.mjs)
