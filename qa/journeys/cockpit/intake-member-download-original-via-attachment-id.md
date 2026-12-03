# intake-member-download-original-via-attachment-id

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Originaldatei aus einer Inbox-Aufnahme herunterladen  
**Who:** Mitglied und Kurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Dokumentierten Download mit attachment.file_id und separat mit Files-ID aufrufen.  
**Read back through:** HTTP und Cockpit  
**Status:** automated · suite `intake-original`

**Then (acceptance criteria):**

1. Die im Attachment gelieferte ID lädt die unveränderten Originalbytes.

Harness: [`qa/exploratory/intake-attachments/journey.mjs`](../../../qa/exploratory/intake-attachments/journey.mjs)
