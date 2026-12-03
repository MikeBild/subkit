# mcp-template-url-nonmatch-parity

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Both surfaces return an empty match roster for an unsupported URL and identify Stripe for its documented API host.  
**Who:** Integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Request the template through MCP and compare with a separate HTTP read.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-template-discovery`

**Then (acceptance criteria):**

1. Both surfaces return an empty match roster for an unsupported URL and identify Stripe for its documented API host.

Harness: [`qa/exploratory/mcp-template-discovery/journey.mjs`](../../../qa/exploratory/mcp-template-discovery/journey.mjs)
