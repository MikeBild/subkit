# cli-knowledge-source-lifecycle

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create, rename and retire a knowledge source while preserving its identity  
**Who:** Knowledge curator  
**Given:** Signed Linux CLI and Engine from the subject under test, synthetic knowledge in an isolated server workspace and a separately invited administrator as the independent HTTP reader. The bundle uses topic.md because the root index is deliberately skipped.  
**When:** Create a knowledge source with knowledge-sources create and rename it with knowledge-sources patch; read it back over HTTP, delete it through the supported HTTP delete and read it again.  
**Read back through:** Signed Linux CLI and public HTTP API  
**Status:** automated · suite `launcher-qa14481-cli`

**Then (acceptance criteria):**

1. After the rename, the single-item read returns the original source ID with the new name. After a confirmed delete, the same read returns HTTP 404.

Harness: [`qa/cli/qa14481/cases.mjs`](../../../qa/cli/qa14481/cases.mjs)
