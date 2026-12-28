# chat-member-unlinks-only-selected-same-name-attachment

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Unlink one specific attachment of two same-name attachments from the chat  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Unlink one specific attachment of two same-name attachments from the chat.  
**Read back through:** Documented HTTP API  
**Status:** automated · suite `launcher-qa14504-chat-attachments`

**Then (acceptance criteria):**

1. Unlinking the selected attachment slug removes exactly that relationship. Its stored file remains readable, and the same-name sibling retains its separate link and bytes.

Harness: [`qa/chat-attachments/qa14504/journey.mjs`](../../../qa/chat-attachments/qa14504/journey.mjs)
