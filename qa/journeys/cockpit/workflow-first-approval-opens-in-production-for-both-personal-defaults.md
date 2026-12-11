# workflow-first-approval-opens-in-production-for-both-personal-defaults

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Review the first approval of a new draft in Production  
**Who:** Workspace administrator and member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open one draft for each personal environment and a second member draft. Compare the first preview with the independently read version and environment.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated · suite `first-time-settings`

**Then (acceptance criteria):**

1. The first approval opens in Production for both personal defaults. Both previews are eligible and leaving the review keeps the draft inactive.

Harness: [`qa/exploratory/first-time-settings/journey.mjs`](../../../qa/exploratory/first-time-settings/journey.mjs)
