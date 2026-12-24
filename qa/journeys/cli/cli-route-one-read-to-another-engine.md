# cli-route-one-read-to-another-engine

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Route a single health read to another engine  
**Who:** CLI operator  
**Given:** Temporary configuration and two isolated simulated HTTP engines; no real accounts or providers.  
**When:** Read health with --profile secondary, then start a new CLI process and read health without override.  
**Read back through:** Signed Linux CLI and loopback HTTP  
**Status:** automated · suite `launcher-qa14492-cli`

**Then (acceptance criteria):**

1. A single health read reaches the explicitly selected engine. The next unqualified read reaches the original active engine.

Harness: [`qa/cli/qa14492/cases.mjs`](../../../qa/cli/qa14492/cases.mjs)
