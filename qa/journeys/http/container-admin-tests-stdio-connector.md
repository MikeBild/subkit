# container-admin-tests-stdio-connector

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find out whether a local MCP server can be used from my Docker installation.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Turn stdio on, have another admin confirm the exact fixture command, then test its connection.  
**Read back through:** Engine HTTP API on Docker  
**Status:** automated · suite `launcher-container-admin-tests-stdio-connector`

**Then (acceptance criteria):**

1. An engine in a Docker container refuses stdio.

Harness: [`qa/exploratory/container-admin-tests-stdio-connector/journey.mjs`](../../../qa/exploratory/container-admin-tests-stdio-connector/journey.mjs)
