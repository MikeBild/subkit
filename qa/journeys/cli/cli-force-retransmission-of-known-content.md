# cli-force-retransmission-of-known-content

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Force a fresh transfer of a previously delivered file  
**Who:** CLI operator delivering a file  
**Given:** A disposable SubKit installation built from the subject under test: signed Linux CLI and Engine, synthetic credentials, a 6 MiB file delivered once before and independent loopback HTTP.  
**When:** Deliver the file, repeat the plain upload as the deduplicated control, then force a fresh transfer of the same file with files upload --no-dedup.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** automated, known to fail · suite `launcher-qa14477-cli` · [#586](https://github.com/MikeBild/subkit/issues/586) · files upload --no-dedup does not deliver a fresh file. The CLI skips the sha256 dedup probe and sends the 6 MiB file's bytes to a new upload (PUT /v1/files/<new>/upload 200), but POST /v1/files/<new>/finalize answers the earlier record with the same content: finalize looks up a sibling by content hash, deletes the new upload and returns the sibling (apps/engine/src/files/service/intake.ts, finalizeFile). The CLI then reports the earlier file ID, the independent reader gets HTTP 404 for the new upload and the inventory holds only the earlier record, so the documented "--no-dedup forces an upload" still reuses the existing file. Observed on main@d99ffbbf0 with the signed Linux CLI and Engine.

**Then (acceptance criteria):**

1. Uploading a previously delivered file again with --no-dedup transfers its bytes anew and creates a new file record with identical content, while the earlier record stays unchanged.

Harness: [`qa/cli/qa14477/cases.mjs`](../../../qa/cli/qa14477/cases.mjs)
