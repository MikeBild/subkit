# cli-knowledge-restore-bundle

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover the original content from a previous knowledge bundle version  
**Who:** Knowledge curator  
**Given:** Synthetic knowledge in an isolated Cloud Linux tenant. Real-provider semantic search was outside scope. The bundle used topic.md because the root index is deliberately skipped.  
**When:** Reimport the changed topic as version 2 on the same source, restore version 1 as current version 3, and independently verify the original content hash.  
**Read back through:** Released CLI and public HTTP API  
**Status:** automated · suite `launcher-qa14477-cli`

**Then (acceptance criteria):**

1. After the reimport and the restore, the source ID stays the same. The third version is current and its content hash equals that of the first version.

Harness: [`qa/cli/qa14477/cases.mjs`](../../../qa/cli/qa14477/cases.mjs)
