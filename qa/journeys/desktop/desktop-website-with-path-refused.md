# desktop-website-with-path-refused

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A website entry with a path is refused with an explanation  
**Who:** Desktop user  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Under Websites, enter https://qa-shop.example/checkout and select Add.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Enter only an origin, e.g. https://host:port … – without a path, credentials, query or fragment.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
