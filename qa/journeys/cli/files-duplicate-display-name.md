# files-duplicate-display-name

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep two different documents that have the same display name  
**Who:** Authenticated workspace operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Upload distinct bytes under the same basename and fetch both IDs independently.  
**Read back through:** Released Linux CLI and file HTTP API  
**Status:** automated · suite `cli-files-lifecycle`

**Then (acceptance criteria):**

1. Two list rows have distinct IDs and hashes; each HTTP download matches its fixture.

Harness: [`qa/cli/files-lifecycle.py`](../../../qa/cli/files-lifecycle.py)
