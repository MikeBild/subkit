# cli-result-download-list-distinguishes-uploaded-input

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Distinguish the generated workflow result file from the uploaded input attachment through the CLI  
**Who:** Workspace member retrieving a generated workflow file  
**When:** Upload an input attachment, run an approved workflow whose request step sends it and receives a generated receipt, then read the execution with executions get as a member and download the file it lists under Output files.  
**Read back through:** CLI  
**Status:** automated · suite `launcher-qa14497-cli` · [#620](https://github.com/MikeBild/subkit/issues/620)

**Then (acceptance criteria):**

1. Through the CLI, the generated workflow result file can be distinguished from the uploaded input attachment

Harness: [`qa/cli/qa14497/cases.mjs`](../../../qa/cli/qa14497/cases.mjs)
