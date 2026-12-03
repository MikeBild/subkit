# files-rename-preserves-content

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Rename a file without changing its identity or content  
**Who:** Authenticated workspace operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Patch the name in CLI and fetch metadata and content over HTTP.  
**Read back through:** Released Linux CLI and file HTTP API  
**Status:** automated · suite `cli-files-lifecycle`

**Then (acceptance criteria):**

1. The same ID has the new filename and original SHA-256; downloaded bytes are unchanged.

Harness: [`qa/cli/files-lifecycle.py`](../../../qa/cli/files-lifecycle.py)
