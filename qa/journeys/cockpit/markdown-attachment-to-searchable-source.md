# markdown-attachment-to-searchable-source

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Markdown-Anhang unverändert bis ins Wissen übernehmen  
**Who:** Mitglied und Kurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Mehrzeiliges Markdown hochladen, Original prüfen und in Cockpit als Quelle bestätigen.  
**Read back through:** HTTP und Cockpit  
**Status:** automated · suite `markdown-attachments`

**Then (acceptance criteria):**

1. Originalbytes und Markdown bleiben erhalten; die Quelle erscheint erst nach Freigabe.

Harness: [`qa/exploratory/intake-attachments/journey.mjs`](../../../qa/exploratory/intake-attachments/journey.mjs)
