# package-conflict-only-apply-does-not-record-install

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Applying a conflict-only plan preserves its existing workflow and records no installation.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Apply a conflict-only plan and reopen the workflow and install inventory.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Applying a reviewed conflict-only plan reports the conflict, does not record an installation, and preserves the same workflow revision.

Harness: [`qa/exploratory/package-metadata-contract/journey.mjs`](../../../qa/exploratory/package-metadata-contract/journey.mjs)
