# local-operator-runs-non-ai-workflow-before-model-setup

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Run a saved local dispatch workflow while AI setup is deferred  
**Who:** Local workspace operator  
**Given:** Signed v12.1.6 Local Workspace Engine on managed Linux with disposable fixtures. Desktop GUI and macOS integration are outside scope.  
**When:** Use the signed local workspace launcher, leave AI setup untouched, run the saved quantity workflow, and reopen the execution step through a fresh local session.  
**Read back through:** Released Launcher and HTTP API on managed Linux  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Without first configuring AI, the operator can compute dispatch units and reopen the completed workflow result.

Harness: [`qa/local-workspace-move/operator.mjs`](../../../qa/local-workspace-move/operator.mjs)
