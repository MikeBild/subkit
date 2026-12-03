# desktop-connect-default-address-is-subkit-cloud

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Get started offers SubKit Cloud as the server address and connects to it  
**Who:** New Desktop user  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Select Get started, read the prefilled address, check the connection.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Connected

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
