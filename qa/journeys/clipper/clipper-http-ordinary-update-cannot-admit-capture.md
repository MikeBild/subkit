# clipper-http-ordinary-update-cannot-admit-capture

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Require the intake review path before admission  
**Who:** Intake operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Refuse a direct admitted-state edit without changing the capture and accept a normal review-state update.  
**Read back through:** HTTP (Web Clipper intake)  
**Status:** automated · suite `launcher-clipper-desktop-http-edit-contract`

**Then (acceptance criteria):**

1. An ordinary edit cannot jump to admitted. It returns 400 bad_request, preserves the clip, and accepts a subsequent reviewing edit.

Harness: [`qa/exploratory/clipper-desktop-http-edit-contract/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-edit-contract/journey.mjs)
