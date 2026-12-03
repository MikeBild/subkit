# chat-mcp-review-keeps-selection-after-http-followup

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eine über MCP gestartete Notizprüfung bei einer HTTP-Folgenachricht auf derselben Auswahl halten  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Eine über MCP gestartete Notizprüfung bei einer HTTP-Folgenachricht auf derselben Auswahl halten  
**Read back through:** HTTP MCP authoring and independent conversation HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A review started with one intake ID keeps exactly that locked selection after a later message names a different same-category note. The later message persists in the same conversation and the excluded note is still readable on its own.

Harness: [`qa/chat-package23/r5.mjs`](../../../qa/chat-package23/r5.mjs)
