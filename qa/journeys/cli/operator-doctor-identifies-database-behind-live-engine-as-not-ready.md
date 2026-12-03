# operator-doctor-identifies-database-behind-live-engine-as-not-ready

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Diagnose the database while the Engine remains live  
**Who:** Engine operator  
**Given:** Managed Cloud Linux. Signed Engine and CLI, isolated PostgreSQL and local workspace, previously working synthetic operator profile and independent public HTTP readiness.  
**When:** Reopen doctor with a valid profile before, during and after stopping only PostgreSQL. Independently compare public health and readiness.  
**Read back through:** Public HTTP and signed Linux CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Doctor identifies a live Engine with a failed database readiness check, advises DATABASE_URL and PostgreSQL, then reopens as reachable after recovery.

Harness: [`qa/exploratory/operator-doctor-readiness/journey.mjs`](../../../qa/exploratory/operator-doctor-readiness/journey.mjs)
