# intake-unknown-reference-resolves-to-empty-mentions

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Resolve a missing reference as an empty mention result and keep a known reference resolvable.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Look up a known mention and an unused UUID then reopen the existing record.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-intake-query`

**Then (acceptance criteria):**

1. A lookup by an unused UUID returns an empty mention result. A known item returns exactly its own reference.

Harness: [`qa/exploratory/intake-query/journey.mjs`](../../../qa/exploratory/intake-query/journey.mjs)
