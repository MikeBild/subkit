# clipper-key-is-session-only-across-browser-restart

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After a browser restart the settings keep the engine address and language but not the API key; the popup asks for the key, nothing is collected, and the key was never written to the profile on disk.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** After a browser restart the settings keep the engine address and language but not the API key; the popup asks for the key, nothing is collected, and the key was never written to the profile on disk.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. After a browser restart, paste the key again; "Privacy" explains why.
2. - **Your API key** sits only in the browser's session storage and is never written to your device. That is why you paste it again after a browser restart or a reload of the extension. A key from the **Web Clipper** preset only views and edits collected items (`intake:read`, `intake:write`), including other people's clips in this workspace. Revoke it in the Cockpit when you no longer need it.
3. The message “Set an engine address and API key first. …" or "Set an engine address before capturing.” is shown (Enter both in the settings (⚙) and save. After a browser restart, paste the key again).

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
