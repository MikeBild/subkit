# cli-recover-from-wrong-workflow-input-type

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Correct a wrong workflow input type after a refusal  
**Who:** Workflow operator  
**Given:** Signed Linux CLI and Engine from the subject under test, a saved workflow whose input schema requires text, synthetic data and a separately invited administrator as the independent HTTP reader.  
**When:** Start a saved workflow by CLI with a number where its schema requires text. Retry with the correct Unicode string and read both execution histories separately.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** automated · suite `launcher-qa14481-cli`

**Then (acceptance criteria):**

1. An invalid input type returns HTTP 400 input_schema_violation and leaves no new execution. The corrected input succeeds and leaves exactly one execution.

Harness: [`qa/cli/qa14481/cases.mjs`](../../../qa/cli/qa14481/cases.mjs)
