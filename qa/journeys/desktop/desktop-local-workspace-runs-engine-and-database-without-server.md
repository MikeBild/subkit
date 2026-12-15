# desktop-local-workspace-runs-engine-and-database-without-server

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Only on this Mac runs a workspace with its own database and engine, without a server  
**Who:** Desktop user  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Start the signed app on an empty profile, select Get started, Only on this Mac, keep the data folder, enter a name, select Next, wait for successful provisioning and select the enabled Done button.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. With **Only on this Mac**, the database and the engine run on your Mac, without a server: the Cockpit opens, the bundled Engine under the profile answers it, the data folder holds the workspace data and no profile points at a server.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
