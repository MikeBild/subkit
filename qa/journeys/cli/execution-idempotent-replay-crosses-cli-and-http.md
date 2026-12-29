# execution-idempotent-replay-crosses-cli-and-http

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Replay a call first sent through HTTP from the CLI without creating another execution.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Replay an HTTP-started execution using the same key, environment and input through the CLI.  
**Read back through:** HTTP + CLI  
**Status:** automated · suite `launcher-qa14506-cli`

**Then (acceptance criteria):**

1. A key first used in a direct HTTP call replays the original execution when sent by the CLI, and only one run exists.

Harness: [`qa/cli/qa14506/cases.mjs`](../../../qa/cli/qa14506/cases.mjs)
