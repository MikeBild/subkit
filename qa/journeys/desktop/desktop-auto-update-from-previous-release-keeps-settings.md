# desktop-auto-update-from-previous-release-keeps-settings

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Desktop on the previous release updates itself to the newest release and keeps the user's settings  
**Who:** Desktop user on an older release  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Install the previous signed release, switch on quiet hours and local use of this Mac, let the app download the newest release, restart to install it, relaunch the same profile.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. SubKit Desktop <new> is downloaded. Restart to install the update, or it is installed the next time you quit.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
