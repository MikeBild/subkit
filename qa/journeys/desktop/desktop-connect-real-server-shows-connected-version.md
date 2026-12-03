# desktop-connect-real-server-shows-connected-version

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Checking a real SubKit server shows Connected with its version  
**Who:** Self-hosting administrator  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Check a loopback address that relays to a real SubKit server.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Connected
2. Version <server version>

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
