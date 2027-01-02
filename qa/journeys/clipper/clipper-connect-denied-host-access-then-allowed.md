# clipper-connect-denied-host-access-then-allowed

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A collector saves the connection, refuses Chrome’s access prompt and sees the documented reason, then saves again, allows access and gets a checked connection.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** A collector saves the connection, refuses Chrome’s access prompt and sees the documented reason, then saves again, allows access and gets a checked connection.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. Select **Sign in with browser** and allow Chrome to access that address.
2. The sign-in window closes and the Clipper checks the connection.
3. For an older engine, enter an API key under **Advanced settings** and select **Save connection**.
4. The message “Allow access to this engine to save the connection.” is shown (Save again and allow access when Chrome asks).

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
