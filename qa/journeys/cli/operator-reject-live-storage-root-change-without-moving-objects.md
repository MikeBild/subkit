# operator-reject-live-storage-root-change-without-moving-objects

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the active storage binding after a rejected live edit  
**Who:** Local Engine operator  
**Given:** Managed Cloud Linux with signed Engine and CLI, disposable local-workspace launcher and PostgreSQL, synthetic stock-count bytes and authenticated loopback traffic. Independent Engine output and HTTP controls.  
**When:** Attempt to edit the bootstrap binding through Settings, reopen the live binding and upload a new file.  
**Read back through:** HTTP settings, signed CLI and filesystem  
**Status:** automated · suite `launcher-qa14522-cli`

**Then (acceptance criteria):**

1. The normal Settings API refuses edits to the bootstrap storage binding, and a later upload still lands in the original root.

Harness: [`qa/cli/qa14522/cases.mjs`](../../../qa/cli/qa14522/cases.mjs)
