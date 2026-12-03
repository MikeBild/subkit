# cli-operator-recover-mistyped-profile

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from a mistyped environment switch without losing the active environment  
**Who:** CLI operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Show the current profile, try an unknown profile, then select the intended profile  
**Read back through:** Released Linux SubKit CLI  
**Status:** automated · suite `cli-profile-local`

**Then (acceptance criteria):**

1. A mistyped profile is rejected and the current profile stays active. Selecting the intended profile then persists its name and engine URL in a fresh process.

Harness: [`qa/cli/profile-recovery.py`](../../../qa/cli/profile-recovery.py)
