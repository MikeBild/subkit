# chat-mcp-review-keeps-selection-after-http-followup

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep an MCP note review locked to its selection after an HTTP follow-up  
**Who:** Workspace member  
**Given:** Current-main server Engine, synthetic identities, independent credentials and disposable PostgreSQL and S3 storage.  
**When:** Start an MCP review with the first note, send an HTTP follow-up naming the second, then read the same conversation and excluded note through HTTP.  
**Read back through:** HTTP MCP authoring and independent conversation HTTP API  
**Status:** automated · suite `launcher-qa5-mcp`

**Then (acceptance criteria):**

1. A review started with one intake ID keeps exactly that locked selection after a later message names a different same-category note. The later message persists in the same conversation and the excluded note is still readable on its own.

Harness: [`qa/mcp/qa5/journey.mjs`](../../../qa/mcp/qa5/journey.mjs)
