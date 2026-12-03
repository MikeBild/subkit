# desktop-connect-ask-administrator-copies-update-request

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ask an administrator copies an update request for a too-old server  
**Who:** Team member without server access  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Check a too-old server, select Ask an administrator, read the pasteboard.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Please update the SubKit server <host> from version 12.0.0 to <minimum server version> or later so SubKit Desktop can connect.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
