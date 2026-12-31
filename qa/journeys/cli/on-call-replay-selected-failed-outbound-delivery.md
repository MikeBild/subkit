# on-call-replay-selected-failed-outbound-delivery

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Replay a selected failed outbound delivery  
**Who:** On-call operator  
**Given:** Signed Engine and CLI on Managed Linux with controlled HTTP loopback receivers and the documented permissive setting of the disposable Engine. Real workflow events and no external services.  
**When:** Select a real HTTP 503 delivery attempt in the CLI history, restore the receiver and replay the attempt once.  
**Read back through:** CLI, HTTP and receiver journal  
**Status:** automated · suite `launcher-qa14520-cli`

**Then (acceptance criteria):**

1. After the receiver is restored, the CLI command replays the selected delivery attempt with the original event. An attempt that already succeeded remains unchanged.

Harness: [`qa/cli/qa14520/cases.mjs`](../../../qa/cli/qa14520/cases.mjs)
