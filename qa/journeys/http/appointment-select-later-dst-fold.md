# appointment-select-later-dst-fold

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Resolve a doubled local appointment time unambiguously  
**Who:** Financial auditor and appointment operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Enter New York 01:30 on the autumn daylight-saving change, first without choosing an instance, then confirm the later instance and check the recipient view.  
**Read back through:** Approved workflow and independent result readback  
**Status:** automated · suite `business-data-appointment-dst-fold`

**Then (acceptance criteria):**

1. The ambiguous time produces no result without a choice. The later instance stays at 01:30 with UTC−05:00 and is rendered correctly for Phoenix.

Harness: [`qa/business-data/decision-goals.mjs`](../../../qa/business-data/decision-goals.mjs)
