# clipper-http-recapture-keeps-manual-working-copy-and-adds-source-evidence

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recollect an edited page without replacing the working copy  
**Who:** Intake operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Recollect the same still-open page, preserving the manual working edit while attaching the new source capture.  
**Read back through:** HTTP (Web Clipper intake)  
**Status:** automated · suite `launcher-clipper-desktop-http-edit-contract`

**Then (acceptance criteria):**

1. A fresh collection of the same open source keeps its existing item and edited working copy, and increments its evidence with a new source capture.

Harness: [`qa/exploratory/clipper-desktop-http-edit-contract/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-edit-contract/journey.mjs)
