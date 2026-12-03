# document-package-reopen-corrected-handover-in-another-installation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Deliver a corrected dock handover to a receiving member in another installation.  
**Who:** Receiving dispatch member  
**Given:** Two signed v12.1.6 managed Linux Engine processes, separate databases and object-store buckets, synthetic document and independent target member. Current standalone files only.  
**When:** Replace the original handover, export files, review and apply the import, then reopen the corrected section as a target member.  
**Read back through:** Cockpit package export and import, member preview and independent HTTP download  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A document-only package contains the corrected current handover, and a member in an independent target installation can reopen the exact corrected section and bytes.

Harness: [`qa/exploratory/package-credential-handoff/curated-document.mjs`](../../../qa/exploratory/package-credential-handoff/curated-document.mjs)
