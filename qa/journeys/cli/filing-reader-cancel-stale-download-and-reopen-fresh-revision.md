# filing-reader-cancel-stale-download-and-reopen-fresh-revision

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Abort an in-flight synthetic SEC filing conversion from the signed CLI, rerun the same recipe, and reopen only the fresh filing revision.  
**Who:** Filing reader  
**Given:** Signed standalone Linux Engine in local workspace mode on Managed Cloud, isolated release Compose PostgreSQL, filesystem object storage and loopback synthetic receiver.  
**When:** Launch the published filing recipe for a held synthetic revision, abort using the signed CLI, rerun through HTTP and reopen both histories.  
**Read back through:** Signed Linux CLI abort, HTTP execution and signed local workspace session  
**Status:** automated · suite `launcher-recipe-filing-retry`

**Then (acceptance criteria):**

1. The original execution ends aborted without stale output. The same workflow version reruns with parent lineage, and only the fresh revision appears in the new result.

Harness: [`qa/exploratory/package18-recipes/journey.mjs`](../../../qa/exploratory/package18-recipes/journey.mjs)
