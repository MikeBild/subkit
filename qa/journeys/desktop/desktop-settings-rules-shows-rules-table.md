# desktop-settings-rules-shows-rules-table

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Settings → Rules in Desktop shows every approval rule in one table  
**Who:** Workspace administrator in Desktop  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Start the signed app on an empty profile, select Get started, Only on this Mac, finish setup, open Settings and select Rules.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly` · [#1681](https://github.com/MikeBild/subkit/issues/1681)

**Then (acceptance criteria):**

1. Settings → Rules shows one table with the columns Rule, Where it is set, Ask before a call and Last 7 days, and the bundled Engine answers its read of the workspace rules.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
