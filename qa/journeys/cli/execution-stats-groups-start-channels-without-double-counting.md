# execution-stats-groups-start-channels-without-double-counting

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile a grouped channel report with independently read executions from both channels.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Group execution statistics by recorded launch channel.  
**Read back through:** HTTP + CLI  
**Status:** automated · suite `launcher-qa14506-cli`

**Then (acceptance criteria):**

1. Statistics group two CLI and one direct API run without duplication; the per-channel counts reconcile with the reopened executions.

Harness: [`qa/cli/qa14506/cases.mjs`](../../../qa/cli/qa14506/cases.mjs)
