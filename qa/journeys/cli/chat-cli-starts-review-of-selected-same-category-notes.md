# chat-cli-starts-review-of-selected-same-category-notes

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Review only selected notes from the same category in chat  
**Who:** Workspace member  
**Given:** Signed Engine and Linux CLI built from current main, isolated synthetic workspace and independent HTTP credential.  
**When:** Create three notes in one category, list existing conversations, review two explicit IDs with the CLI, then read the linked conversation and saved scope through HTTP.  
**Read back through:** Signed Linux CLI and independent HTTP readback  
**Status:** automated · suite `launcher-selected-note-review`

**Then (acceptance criteria):**

1. The signed CLI prints a link to one new review conversation. Its persisted scope contains the two explicitly selected note IDs and excludes a third note in the same category.

Harness: [`qa/cli/selected-note-review/journey.mjs`](../../../qa/cli/selected-note-review/journey.mjs)
