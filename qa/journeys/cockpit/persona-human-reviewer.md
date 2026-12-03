# persona-human-reviewer

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Decline one proposal and separately approve the same synthetic write for one run  
**Who:** Second human approver  
**Given:** Two named synthetic users, inactive draft, isolated development-only HTTP notice fixture, initially zero deliveries.  
**When:** Decline the first approval, approve a renewed request, run once, retry, and read the audit trail.  
**Read back through:** Cockpit browser approvals plus public HTTP API execution/audit readback  
**Status:** automated · suite `personas`

**Then (acceptance criteria):**

1. One actual fixture delivery and audit actions tied to the decisions and run. Zero deliveries after decline and no additional deliveries after the run limit.

Harness: [`qa/personas/personas.json`](../../../qa/personas/personas.json)
