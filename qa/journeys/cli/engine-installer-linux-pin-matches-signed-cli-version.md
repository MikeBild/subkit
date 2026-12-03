# engine-installer-linux-pin-matches-signed-cli-version

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use the served Linux installer to discover the version of the independently signed CLI.  
**Who:** Release operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Read the Linux installer and query the version of the separately verified CLI binary.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The Linux installer defaults to the serving release and offers the configured Engine bundle, matching the independently verified CLI version.

Harness: [`qa/exploratory/release-distribution-contract/journey.mjs`](../../../qa/exploratory/release-distribution-contract/journey.mjs)
