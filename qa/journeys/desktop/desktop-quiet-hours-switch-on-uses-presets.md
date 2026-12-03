# desktop-quiet-hours-switch-on-uses-presets

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Switching on quiet hours uses the documented presets and survives a relaunch  
**Who:** Desktop user  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Open Settings with Command-comma, switch on Quiet hours, relaunch and read the switch.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Quiet hours are on from 22:00 to 07:00 and stay on in a fresh process.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
