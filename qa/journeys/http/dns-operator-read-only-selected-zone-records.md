# dns-operator-read-only-selected-zone-records

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen the exact DNS records for the selected Cloudflare zone, preserving Unicode text and excluding records from the neighboring synthetic zone.  
**Who:** DNS operator  
**Given:** Signed Linux Engine, isolated Compose workspace and independent synthetic HTTP receiver.  
**When:** Clone the published Cloudflare List DNS records recipe, configure its connector ID and result selector, and run it for the Munich fixture zone.  
**Read back through:** HTTP with signed Chromium session for activation  
**Status:** automated · suite `launcher-recipe-dns-records`

**Then (acceptance criteria):**

1. One authenticated page-1 request targets the selected zone. Reopened output preserves its TXT record exactly and excludes the Tokyo record.

Harness: [`qa/exploratory/package18-recipes/journey.mjs`](../../../qa/exploratory/package18-recipes/journey.mjs)
