# cli-deliver-export-with-declared-media-type

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Deliver a large JSON export with its chosen media type  
**Who:** CLI operator delivering a file  
**Given:** Signed Linux CLI with isolated loopback upload receiver. The receiver implements the release batch-create, transfer, finalize and existing-file readback contracts. Only client behavior is under test. No real Engine, live workspace or server-side deduplication was exercised.  
**When:** Run files upload export.bin --content-type application/json --json  
**Read back through:** Released Linux CLI and independent loopback HTTP receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Publish a synthetic JSON export exceeding 5 MiB with a generic .bin filename and an explicitly chosen application/json media type. The independent receiver must store the exact bytes and receive that type in the transfer and registration.

Harness: [`qa/cli/streamed-file-delivery.py`](../../../qa/cli/streamed-file-delivery.py)
