# intake-cli-collected-list-drops-discarded-item

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After an item is discarded, show only still-collected items in the signed CLI and verify the discarded item independently.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** List two collected items using the signed CLI, discard one through HTTP, then list the category again.  
**Read back through:** Signed Linux CLI and HTTP  
**Status:** automated · suite `launcher-intake-discovery`

**Then (acceptance criteria):**

1. The CLI list shows both collected items before discarding one, then only its collected sibling. Independent HTTP confirms both records and their separate states.

Harness: [`qa/exploratory/intake-discovery/journey.mjs`](../../../qa/exploratory/intake-discovery/journey.mjs)
