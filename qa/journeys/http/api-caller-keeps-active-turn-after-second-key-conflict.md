# api-caller-keeps-active-turn-after-second-key-conflict

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep an active budgeted turn when a second idempotency key conflicts  
**Who:** Public API caller with a configured caller budget  
**Given:** Managed Cloud, signed Engine from the runner-selected subject, synthetic OIDC caller, disposable PostgreSQL and S3-compatible store, independently gated synthetic HTTP provider.  
**When:** Hold the first provider request for one caller-budget unit, submit a second idempotency key for that unit, replay the original request, release the provider, and reopen the original result and history.  
**Read back through:** Public HTTP and independent synthetic HTTP provider  
**Status:** automated · suite `http-operator-caller-turn-conflict`

**Then (acceptance criteria):**

1. The caller-budget API refuses a different key for a running unit with HTTP 409 turn_busy and stores no second execution. It replays the original key, and the original run finishes.

Harness: [`qa/exploratory/operator-caller-turn-conflict/journey.mjs`](../../../qa/exploratory/operator-caller-turn-conflict/journey.mjs)
