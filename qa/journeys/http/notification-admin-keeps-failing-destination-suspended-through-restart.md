# notification-admin-keeps-failing-destination-suspended-through-restart

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zustellsperre über Engine-Neustart und erneuten Versuch erhalten  
**Who:** Workspace administrator  
**Given:** Managed Cloud, signed Engine, isolated TLS Slack-compatible receiver with one controlled failure destination and independent journal, separate HTTP readback.  
**When:** Drive ten controlled remote rejections, restart before the saved deadline, then recover after the real interval.  
**Read back through:** Signed Engine HTTP and independent Slack-compatible receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ten receiver rejections suspend one channel. Suspension survives Engine restart, keeps requests away from that destination, and clears after a successful retry once the interval expires.
