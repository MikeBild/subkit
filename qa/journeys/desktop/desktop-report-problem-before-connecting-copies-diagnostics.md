# desktop-report-problem-before-connecting-copies-diagnostics

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Report a problem before connecting names its destination and copies cleaned diagnostics  
**Who:** Desktop user stuck before connecting  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Select Report a problem… in the menu bar, then Copy diagnostics.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. The report goes to subkit-cloud.mikebild.dev.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
