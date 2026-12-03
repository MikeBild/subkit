# desktop-signin-keeps-session-not-password

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Signing in keeps a session as in the browser and stores no password  
**Who:** Workspace member  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, loopback receiver journal, timestamped Desktop app log and profile files.  
**When:** Connect to a disposable server, sign in through the browser until first-run setup resumes, quit, relaunch the same profile and open the menu bar.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. SubKit Desktop does not store your password; the sign-in is a session as in the browser: no profile file or saved-login store holds a password, and after the relaunch the app is still signed in with its session.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
