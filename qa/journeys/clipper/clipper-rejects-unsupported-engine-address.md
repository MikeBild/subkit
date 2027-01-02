# clipper-rejects-unsupported-engine-address

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A collector enters addresses with a query, a fragment, a user name and password, or another protocol; the settings refuse each one with the documented message, ask for no browser access and keep the working connection.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** A collector enters addresses with a query, a fragment, a user name and password, or another protocol; the settings refuse each one with the documented message, ask for no browser access and keep the working connection.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. The message “Use an HTTP or HTTPS address.” is shown (Use `http://` or `https://`. The address must not contain a user name, a password, a `?query` or a `#fragment`).
2. A refused address asks for no browser access and leaves the saved connection unchanged.

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
