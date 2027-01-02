# intake-collector-redacts-credential-in-persisted-original

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep credential-like material out of both stored copies of a capture  
**Who:** Intake contributor  
**Given:** Managed Cloud Linux; signed Engine and CLI, synthetic isolated workspace, Cockpit when applicable, built-in mock, and independent readback.  
**When:** Capture ordinary text together with a synthetic credential marker, then reopen with a different member.  
**Read back through:** Intake HTTP API  
**Status:** automated · suite `launcher-qa14524-http-intake`

**Then (acceptance criteria):**

1. Capture a synthetic credential marker and reopen both the captured original and item content to verify redaction.

Harness: [`qa/http-intake/qa14524/cases.mjs`](../../../qa/http-intake/qa14524/cases.mjs)
