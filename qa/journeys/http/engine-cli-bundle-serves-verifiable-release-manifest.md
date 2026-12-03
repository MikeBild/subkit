# engine-cli-bundle-serves-verifiable-release-manifest

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen the release checksum manifest and detached signature through the Engine and verify them independently.  
**Who:** Release operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Fetch the manifest and detached signature and verify them using the release public key.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The served release checksum list and signature match the independently downloaded release and verify using the public key.

Harness: [`qa/exploratory/release-distribution-contract/journey.mjs`](../../../qa/exploratory/release-distribution-contract/journey.mjs)
