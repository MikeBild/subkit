# desktop-language-persists

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the selected native application language after quitting and reopening  
**Who:** Desktop user  
**Given:** Apple Silicon macOS with the nightly resolved signed Desktop release and an isolated profile.  
**When:** Change the visible language selection, quit, reopen the same disposable profile in another process and restore the original selection  
**Read back through:** Signed macOS Desktop Settings via native Accessibility  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. After quitting and reopening in another process, the chosen language remains selected. The original selection can then be restored.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
