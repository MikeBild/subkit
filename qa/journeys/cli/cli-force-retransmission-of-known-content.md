# cli-force-retransmission-of-known-content

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Force a fresh transfer of a previously delivered file  
**Who:** CLI operator delivering a file  
**Given:** A disposable SubKit installation built from the subject under test: signed Linux CLI and Engine, synthetic credentials, a 6 MiB file delivered once before and independent loopback HTTP.  
**When:** Deliver the file, repeat the plain upload as the deduplicated control, then force a fresh transfer of the same file with files upload --no-dedup.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** automated · suite `launcher-qa14477-cli` · [#586](https://github.com/MikeBild/subkit/issues/586)

**Then (acceptance criteria):**

1. Uploading a previously delivered file again with --no-dedup transfers its bytes anew, answers with the existing file and says that the content already existed; the inventory still holds exactly one active file with that content, unchanged and downloadable with the same SHA-256.

Harness: [`qa/cli/qa14477/cases.mjs`](../../../qa/cli/qa14477/cases.mjs)
