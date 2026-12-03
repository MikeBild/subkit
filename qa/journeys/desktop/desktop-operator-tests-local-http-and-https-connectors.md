# desktop-operator-tests-local-http-and-https-connectors

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connect local HTTP and private-CA HTTPS services in Desktop  
**Who:** Desktop user  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Start Only on this Mac. Add and test two web services. For HTTPS, inspect the warning, turn certificate verification back on, paste the mkcert root PEM and test.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Both services work at localhost. Selecting Don’t verify certificate shows the warning.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
