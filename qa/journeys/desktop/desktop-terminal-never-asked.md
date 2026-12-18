# desktop-terminal-never-asked

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Terminal is never offered in the ask  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, signed in to a workspace (needs the Engine sign-in fixture of #1566), timestamped Desktop app log and profile files.  
**When:** Ask the chat to type into Terminal.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64, with an HTTP readback of the device  
**Status:** spec only, waiting for a harness · PROJ-3: SubKit Desktop offered browser control only after the first allowed website and app control only with both macOS permissions, so the chat said control was unavailable without naming why.

**Then (acceptance criteria):**

1. Terminal is refused.
2. No ask appears.
