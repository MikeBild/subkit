# files-upload-and-retrieve-exact-content

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Store a document and retrieve its exact content  
**Who:** Authenticated workspace operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Upload synthetic text, get metadata, find it in the live list and download it.  
**Read back through:** Released Linux CLI and file HTTP API  
**Status:** automated · suite `cli-files-lifecycle`

**Then (acceptance criteria):**

1. Downloaded SHA-256 equals the locally generated synthetic content SHA-256.

Harness: [`qa/cli/files-lifecycle.py`](../../../qa/cli/files-lifecycle.py)
