# workflow-file-transfer

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Bring a workflow definition into a second workspace and verify it has its own version and authority state  
**Who:** Workflow author  
**Given:** Separate synthetic Cloud stacks, deterministic transform, no dedicated export and no workflow tag contract.  
**When:** Use get to recreate the definition file, edit the name, then validate and create the copy  
**Read back through:** Released workflow CLI and public HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Save the public definition in a different workspace with one intentional name edit; confirm field readback and scoped approval separation.

Harness: [`qa/exploratory/workflow-portability.py`](../../../qa/exploratory/workflow-portability.py)
