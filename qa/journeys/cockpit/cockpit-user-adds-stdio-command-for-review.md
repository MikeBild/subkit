# cockpit-user-adds-stdio-command-for-review

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save a local MCP server by command in the connector wizard and review it before allowing it.  
**Who:** Desktop user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Choose Add connector, Set up by hand, MCP server and Local command. Enter the fixture program and arguments, then choose Next and Connect.  
**Read back through:** Cockpit in Chromium, Engine HTTP API for the creation control and readback  
**Status:** automated · suite `launcher-cockpit-user-adds-stdio-command-for-review` · [#970](https://github.com/MikeBild/subkit/issues/970)

**Then (acceptance criteria):**

1. The chat and the Cockpit may enter a command, but they do not start it.

Harness: [`qa/exploratory/cockpit-user-adds-stdio-command-for-review/journey.mjs`](../../../qa/exploratory/cockpit-user-adds-stdio-command-for-review/journey.mjs)
