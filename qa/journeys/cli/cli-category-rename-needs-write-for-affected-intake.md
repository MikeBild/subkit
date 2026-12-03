# cli-category-rename-needs-write-for-affected-intake

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Protect intake from a cross-catalog rename without intake write authority  
**Who:** Scoped category curator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Use a scoped CLI credential to rename an ordinary category, then attempt the same on a mixed workflow and intake category.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A scoped curator can rename an ordinary category, but a mixed category with protected intake is denied and the workflow and intake record stay in place.

Harness: [`qa/cli/workflow-operations/reject-and-recover.mjs`](../../../qa/cli/workflow-operations/reject-and-recover.mjs)
