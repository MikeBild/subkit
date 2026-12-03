# files-unconfirmed-non-tty-delete

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep a file when deletion is unconfirmed  
**Who:** Authenticated workspace operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cancel interactively as a control. Then invoke delete with closed stdin and no override on two independent uploads.  
**Read back through:** Released Linux CLI and file HTTP API  
**Status:** automated · suite `cli-files-lifecycle`

**Then (acceptance criteria):**

1. An unconfirmed destructive operation leaves the file listed and retrievable.

Harness: [`qa/cli/files-lifecycle.py`](../../../qa/cli/files-lifecycle.py)
