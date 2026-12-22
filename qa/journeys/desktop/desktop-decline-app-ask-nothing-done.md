# desktop-decline-app-ask-nothing-done

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Declining the app ask leaves the app untouched  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, signed in to a workspace (needs the Engine sign-in fixture of #1566), timestamped Desktop app log and profile files; personal use on, the signed app given Accessibility and Screen Recording (taken back afterwards), one window of a signed third-party app with a team id (Google Chrome on the hosted image) that is not allowed, and a scripted chat model that lists the windows and reads that app's window.  
**When:** Ask the chat to use an app that is not allowed; select Don’t allow.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64, with an HTTP readback of the device  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. The app is not added.
2. Nothing is sent to the app.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
