# cli-execution-window-partitions-offset-boundary

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Partition workflow history at an exact start instant in offset time  
**Who:** Workflow history reader  
**Given:** Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.  
**When:** Run a saved workflow twice, then list executions in two adjacent CLI windows expressed in UTC+05:45. Independently query the equivalent UTC windows as a separate HTTP identity.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** automated · suite `cli-workflow-boundaries`

**Then (acceptance criteria):**

1. A UTC+05:45 window includes an execution at the lower start instant and excludes one at the upper instant. The adjacent window contains only the second execution.

Harness: [`qa/cli/workflow-operations/boundaries.mjs`](../../../qa/cli/workflow-operations/boundaries.mjs)
