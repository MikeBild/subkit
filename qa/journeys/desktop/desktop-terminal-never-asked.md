# desktop-terminal-never-asked

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Terminal is never offered in the ask  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, signed in to a workspace (needs the Engine sign-in fixture of #1566), timestamped Desktop app log and profile files; personal use on, the signed app given Accessibility and Screen Recording (taken back afterwards), Terminal running with a window, one window of a signed third-party app that is not allowed (Google Chrome on the hosted image) as the control the listing offers, and a scripted chat model that lists the windows and reads a Terminal window only when one is offered.  
**When:** Ask the chat to type into Terminal.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64, with an HTTP readback of the device  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Terminal is refused.
2. No ask appears.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
