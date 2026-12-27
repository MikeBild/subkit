# chat-first-11-tray-capture-to-inbox-to-chat

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Capture from the tray and continue in the chat  
**Who:** Desktop user signed in to a workspace  
**Given:** Signed desktop build, signed in.  
**When:** Capture a selection from the tray, open it in the Inbox, then start a chat from the item.  
**Read back through:** Desktop (Swift suite in qa/desktop) and independent HTTP readback  
**Status:** automated · suite `desktop-nightly`

**Then (acceptance criteria):**

1. The tray shows connection state, Inbox count, open, capture, pause, settings and quit
2. The capture appears in the Inbox within seconds
3. “Review in chat” opens a conversation with the item as an @ reference

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
