# desktop-correct-malformed-invitation-input

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Correct malformed invitation input  
**Who:** Desktop user  
**Given:** Apple Silicon macOS with the nightly resolved signed Desktop release and an isolated profile.  
**When:** Open the invitation form, submit incomplete text and replace it.  
**Read back through:** Signed macOS Desktop via native Accessibility  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. Desktop explains the invalid input and accepts replacement text.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
