# chat-composer-rejects-oversized-attachment-without-creating-file

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einen zu großen Chat-Anhang ohne Teilwirkung abweisen  
**Who:** Workspace member  
**Given:** Signed release container, synthetic bytes, independent same-member readback and fresh Chromium session.  
**When:** Submit a text attachment one byte above 5 MiB while another file is pending, then submit one exactly at the limit and reopen the tray.  
**Read back through:** Documented composer HTTP surface, separate Cockpit session and file inventory  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The oversized attachment returns HTTP 413 and changes neither the tray nor stored file IDs. The exact-limit attachment is accepted with identical content.

Harness: [`qa/exploratory/chat-composer-handoff/cases.mjs`](../../../qa/exploratory/chat-composer-handoff/cases.mjs)
