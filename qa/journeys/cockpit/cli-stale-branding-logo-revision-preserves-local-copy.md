# cli-stale-branding-logo-revision-preserves-local-copy

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the exported logo when an obsolete revision is refused  
**Who:** Workspace asset operator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Export the initial branding logo, publish a new revision, retry the obsolete revision against the existing destination, and compare the recovered current file with an independent HTTP download.  
**Read back through:** Signed Linux CLI, independent member HTTP download and Cockpit logo display  
**Status:** automated · suite `launcher-qa14526-cockpit`

**Then (acceptance criteria):**

1. An explicitly obsolete logo revision yields HTTP 404, preserving the existing destination. The current revision returns the same normalized PNG in an independent authenticated HTTP read and CLI export.

Harness: [`qa/cockpit/qa14526/journey.mjs`](../../../qa/cockpit/qa14526/journey.mjs)
