# cli-retain-last-complete-local-copy-during-interrupted-download

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preserve the last complete local export when refreshing it over an interrupted connection  
**Who:** CLI operator refreshing an approved local export  
**When:** Download an approved export with files download --output, replace it on the Engine, refresh the local copy over a connection cut after 64 KiB, then refresh again over a healthy connection.  
**Read back through:** CLI  
**Status:** automated · suite `launcher-qa14497-cli` · [#592](https://github.com/MikeBild/subkit/issues/592)

**Then (acceptance criteria):**

1. Preserve the last complete local export when refreshing it over an interrupted connection

Harness: [`qa/cli/qa14497/cases.mjs`](../../../qa/cli/qa14497/cases.mjs)
