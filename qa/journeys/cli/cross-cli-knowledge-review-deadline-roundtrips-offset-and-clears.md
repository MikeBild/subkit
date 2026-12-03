# cross-cli-knowledge-review-deadline-roundtrips-offset-and-clears

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Set a knowledge review deadline with a fractional offset and clear it without replacing the source.  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Set a knowledge review deadline with a fractional offset and clear it without replacing the source.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-cli-b`

**Then (acceptance criteria):**

1. The selected offset deadline is saved as its UTC instant, then none clears only the deadline on the same source.

Harness: [`qa/exploratory/cross-knowledge-cli-b/journey.mjs`](../../../qa/exploratory/cross-knowledge-cli-b/journey.mjs)
