# cli-rename-file-at-openapi-unicode-length-limit

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover a valid Unicode file name at the exact character limit  
**Who:** File curator  
**Given:** Signed Linux CLI and Engine from the subject under test, a stored synthetic file and a separately invited administrator as the independent HTTP reader.  
**When:** Rename a stored file to 255 characters through the CLI, then attempt 256. Read the name, ID and downloaded bytes independently after both requests.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** automated · suite `launcher-qa14481-cli`

**Then (acceptance criteria):**

1. A filename of exactly 255 characters is saved, including multibyte characters. A 256-character attempt receives HTTP 400 bad_request and preserves the accepted name and bytes.

Harness: [`qa/cli/qa14481/cases.mjs`](../../../qa/cli/qa14481/cases.mjs)
