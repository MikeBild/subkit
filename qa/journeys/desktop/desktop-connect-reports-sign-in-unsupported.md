# desktop-connect-reports-sign-in-unsupported

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A server that does not accept the Desktop sign-in callback is reported  
**Who:** Self-hosting administrator  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Check a loopback server whose descriptor lists only a foreign login callback.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Sign-in not supported
2. Update the server or SubKit Desktop.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
