# desktop-http-json-document-preserves-nested-formatting

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A structured JSON attachment retains its original spacing and nested Unicode text in the collected body and download.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A structured JSON attachment retains its original spacing and nested Unicode text in the collected body and download.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-lifecycle/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-lifecycle/journey.mjs)
