# local-workspace-move-export-import-readback

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Move a local workspace skill to a separately operated server  
**Who:** Local workspace operator  
**Given:** Signed v12.1.6 Local Workspace Engine on managed Linux with disposable fixtures. Desktop GUI and macOS integration are outside scope.  
**When:** Start the local workspace through its launcher, export a synthetic skill using move-to-server, then preview and apply to a separate signed server.  
**Read back through:** Released Launcher and HTTP API on managed Linux  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The genuine local move export contains the operator skill, the destination previews and installs it, and both workspaces retain a readable copy.

Harness: [`qa/local-workspace-move/journey.mjs`](../../../qa/local-workspace-move/journey.mjs)
