# desktop-connect-refuses-too-old-server

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A server older than the app supports is refused without changes  
**Who:** Self-hosting administrator  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Check a loopback server whose service descriptor reports version 12.0.0.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Version 12.0.0 isn’t supported
2. This app needs <minimum server version> or later. Nothing was changed.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
