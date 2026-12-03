# cross-cli-knowledge-import-skips-sidecar-files

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Import only the Markdown content and verify a colocated text sidecar is not ingested.  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Import only the Markdown content and verify a colocated text sidecar is not ingested.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-cli-b`

**Then (acceptance criteria):**

1. A colocated non-Markdown sidecar is not ingested and the CLI reports its omission.

Harness: [`qa/exploratory/cross-knowledge-cli-b/journey.mjs`](../../../qa/exploratory/cross-knowledge-cli-b/journey.mjs)
