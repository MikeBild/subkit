# cli-download-uses-original-unicode-filename-by-default

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Download under the original Unicode filename without an output override  
**Who:** Document steward  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Upload a CSV with accented and Japanese characters, spaces and literal percent text. Independently reread the stored name and bytes, then download using the default destination.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Default CLI download preserves the exact independent HTTP filename, including literal percent text and Unicode.

Harness: [`qa/cli/workflow-operations/resume-and-names.mjs`](../../../qa/cli/workflow-operations/resume-and-names.mjs)
