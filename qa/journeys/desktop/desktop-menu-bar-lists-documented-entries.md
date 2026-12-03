# desktop-menu-bar-lists-documented-entries

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The menu bar icon offers the documented entries while signed out  
**Who:** Desktop user  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Open the SubKit menu bar icon's menu on a fresh profile.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. The menu has Open SubKit, the status line, Pause notifications for 1 hour, Launch at login, Check for updates, Settings…, Report a problem… and Quit SubKit.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
