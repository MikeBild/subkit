# clipper-rejects-unsupported-engine-address

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A collector enters a plain-HTTP remote address and an address with a query; the settings refuse both with the documented message, ask for no browser access and keep the working connection.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** A collector enters a plain-HTTP remote address and an address with a query; the settings refuse both with the documented message, ask for no browser access and keep the working connection.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. The message “Use an HTTPS address or HTTP on localhost.” is shown (Use `https://`, or `http://` only with `localhost`, `127.0.0.1` or `[::1]`. The address must not contain a user name, a password, a `?query` or a `#fragment`).

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
