# package-cli-export-bytes-match-stored-http-archive

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile CLI-written archive bytes, stored HTTP bytes and SHA-256.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Export through signed CLI and reopen the stored archive with a separate HTTP credential.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The exported file written by the signed CLI matches the stored HTTP bytes and advertised checksum exactly.

Harness: [`qa/exploratory/package-archive-contract/journey.mjs`](../../../qa/exploratory/package-archive-contract/journey.mjs)
