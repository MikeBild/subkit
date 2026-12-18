# desktop-personal-on-installs-browser

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Turning on personal use installs the browser without allowing a website  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, signed in to a workspace (needs the Engine sign-in fixture of #1566), timestamped Desktop app log and profile files.  
**When:** In a fresh profile, turn on Personal use in Settings and allow no website; wait for the install.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64, with an HTTP readback of the device  
**Status:** spec only, waiting for a harness · PROJ-3: SubKit Desktop offered browser control only after the first allowed website and app control only with both macOS permissions, so the chat said control was unavailable without naming why.

**Then (acceptance criteria):**

1. The browser installs with zero allowed websites.
2. The device reports browser for personal use.
