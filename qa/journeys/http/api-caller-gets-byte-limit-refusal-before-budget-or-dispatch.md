# api-caller-gets-byte-limit-refusal-before-budget-or-dispatch

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refuse oversized UTF-8 input before allocating caller budget  
**Who:** Public API caller with a configured input byte guard  
**Given:** Managed Cloud, signed Linux Engine, synthetic OIDC users and independent HTTP provider.  
**When:** Submit multibyte UTF-8 strings and serialized JSON objects at 40 and 41 bytes. Reopen caller budget and execution history, and compare with the independent provider receipts.  
**Read back through:** Public budget and executions HTTP API, independent synthetic HTTP provider  
**Status:** automated · suite `http-budget-utf8-input`

**Then (acceptance criteria):**

1. A 40-byte UTF-8 string and a 40-byte serialized JSON object are accepted. Their 41-byte variants return HTTP 400 invalid without consuming a unit, creating an execution or dispatching a request.

Harness: [`qa/exploratory/operator-caller-budget-utf8-input/journey.mjs`](../../../qa/exploratory/operator-caller-budget-utf8-input/journey.mjs)
