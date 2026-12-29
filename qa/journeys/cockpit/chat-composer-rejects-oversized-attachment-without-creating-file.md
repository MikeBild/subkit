# chat-composer-rejects-oversized-attachment-without-creating-file

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refuse an oversized chat attachment without a partial effect  
**Who:** Workspace member  
**Given:** Signed release container, synthetic bytes, independent same-member readback and fresh Chromium session.  
**When:** Submit a text attachment one byte above 5 MiB while another file is pending, then submit one exactly at the limit and reopen the tray.  
**Read back through:** Documented composer HTTP surface, separate Cockpit session and file inventory  
**Status:** automated · suite `launcher-qa14510-cockpit`

**Then (acceptance criteria):**

1. The oversized attachment returns HTTP 413 and changes neither the tray nor stored file IDs. The exact-limit attachment is accepted with identical content.

Harness: [`qa/cockpit/qa14510/journey.mjs`](../../../qa/cockpit/qa14510/journey.mjs)
