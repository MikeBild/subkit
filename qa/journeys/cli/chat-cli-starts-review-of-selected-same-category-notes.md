# chat-cli-starts-review-of-selected-same-category-notes

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aus der CLI nur ausgewählte Notizen derselben Kategorie im Chat prüfen  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Aus der CLI nur ausgewählte Notizen derselben Kategorie im Chat prüfen  
**Read back through:** Signed Linux CLI and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The signed CLI prints a link to one new review conversation. Its persisted scope contains the two explicitly selected note IDs and excludes a third note in the same category.

Harness: [`qa/chat-package23/r4.mjs`](../../../qa/chat-package23/r4.mjs)
