# intake-collector-redacts-credential-in-persisted-original

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep credential-like material out of both stored copies of a capture  
**Who:** Intake contributor  
**Given:** Managed Cloud Linux; signed Engine and CLI, synthetic isolated workspace, Cockpit when applicable, built-in mock, and independent readback.  
**When:** Capture ordinary text together with a synthetic credential marker, then reopen with a different member.  
**Read back through:** Intake HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Capture a synthetic credential marker and reopen both the captured original and item content to verify redaction.

Harness: [`qa/knowledge-intake/journey.mjs`](../../../qa/knowledge-intake/journey.mjs)
