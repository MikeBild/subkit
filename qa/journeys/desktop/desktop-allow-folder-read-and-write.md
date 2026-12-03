# desktop-allow-folder-read-and-write

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Allowing a folder with Read and write access stores write access  
**Who:** Desktop user letting SubKit save files  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Under Folders, Choose folder…, pick a disposable folder, then set its Access to Read and write.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. The folder is stored with Read and write access.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
