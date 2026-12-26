# desktop-new-website-keeps-runner-running

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Allowing a website keeps an open chat browser session running  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, signed in to a workspace (needs the Engine sign-in fixture of #1566), timestamped Desktop app log and profile files; personal use on with no website and the Websites tab open, the browser runtime installed (the device reports browser for personal use), a page server of the harness on the Mac's local-network address, and a scripted chat model that opens https://example.com, tries the local address, waits until the website was added and opens it again.  
**When:** While a chat browser step has a page open, add a website under Websites.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64, with an HTTP readback of the device  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. The runner does not restart.
2. The new website applies at once.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
