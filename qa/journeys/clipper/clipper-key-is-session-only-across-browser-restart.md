# clipper-key-is-session-only-across-browser-restart

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After a browser restart the settings keep the engine address and language but not the API key; the popup asks for the key, nothing is collected, and the key was never written to the profile on disk.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** After a browser restart the settings keep the engine address and language but not the API key; the popup asks for the key, nothing is collected, and the key was never written to the profile on disk.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. - **Your credentials** stay in the browser’s session storage. Sign in again after restarting the browser.
2. - **What the key can reach:** the **Web Clipper** preset grants only viewing and editing collected items (`intake:read`, `intake:write`), including other people's clips in your workspace. Revoke the key in the Cockpit when you no longer need it.
3. The message “Sign in through the connection settings to collect pages.” is shown (Open settings (⚙), check the address and select **Sign in with browser**).

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
