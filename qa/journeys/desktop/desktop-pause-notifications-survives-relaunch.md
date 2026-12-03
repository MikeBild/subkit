# desktop-pause-notifications-survives-relaunch

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pausing notifications for one hour holds across a relaunch  
**Who:** Desktop user in a meeting  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Select Pause notifications for 1 hour, quit, relaunch and open the menu.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. The pause is stored for one hour and the menu of the new process offers Resume notifications.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
