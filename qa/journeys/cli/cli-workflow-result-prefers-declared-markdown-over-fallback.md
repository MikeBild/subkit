# cli-workflow-result-prefers-declared-markdown-over-fallback

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Store the declared Markdown result when a fallback field is also present  
**Who:** Workflow report reader  
**Given:** Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.  
**When:** Run an approved workflow with a declared text/markdown field and a competing result_markdown field, then reopen the stored report through a separate authenticated HTTP identity.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** automated · suite `launcher-qa14498-cli`

**Then (acceptance criteria):**

1. When a successful run emits both a declared text/markdown field and result_markdown, the stored report is the declared field.

Harness: [`qa/cli/qa14498/cases.mjs`](../../../qa/cli/qa14498/cases.mjs)
