# cross-knowledge-tag-overflow-rejects-companion-edit-and-recovers

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject an oversized tag edit without modifying its companion field  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reject an over-limit tag update without applying its companion description, then accept a valid update and reopen it through MCP.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-catalog`

**Then (acceptance criteria):**

1. The 20-tag limit rejects a 21-tag update with HTTP 400 bad_request and applies no companion edit. A valid 20-tag save is independently reopened through HTTP and MCP.

Harness: [`qa/exploratory/cross-knowledge-catalog/journey.mjs`](../../../qa/exploratory/cross-knowledge-catalog/journey.mjs)
