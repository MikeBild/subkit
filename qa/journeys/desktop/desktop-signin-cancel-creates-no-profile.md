# desktop-signin-cancel-creates-no-profile

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Cancelling the browser sign-in in the app creates no profile and no device  
**Who:** Workspace member  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Open the browser sign-in, select Cancel in the app, relaunch.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Nothing happens: no profile and no device is created; a fresh launch shows Welcome again.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
