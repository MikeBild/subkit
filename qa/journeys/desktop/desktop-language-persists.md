# desktop-language-persists

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the selected native application language after quitting and reopening  
**Who:** Desktop user  
**Given:** Hosted Apple Silicon Mac with signed v12.1.6 application and isolated profile. Other native cases have separate outcomes.  
**When:** Change the visible language selection, quit, reopen the same disposable profile in another process and restore the original selection  
**Read back through:** Signed macOS Desktop Settings via native Accessibility  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach einem vollständigen Neustart in einem anderen Prozess ist dieselbe im Profil gewählte Sprache markiert. Die ursprüngliche Sprachauswahl lässt sich anschließend wiederherstellen.

Harness: [`qa/desktop/preferences-persistence.swift`](../../../qa/desktop/preferences-persistence.swift)
