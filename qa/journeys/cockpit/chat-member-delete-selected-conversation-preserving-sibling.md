# chat-member-delete-selected-conversation-preserving-sibling

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Permanently delete the selected chat and keep the similarly named chat  
**Who:** Workspace member  
**Given:** Signed Linux Engine v12.1.6, Chromium, a synthetic member and the bundled mock for model responses. Isolated test data, no Slack.  
**When:** Create two similarly named chats. Open the draft chat, choose Delete in its menu and confirm the dialog for exactly this chat.  
**Read back through:** Cockpit chat and independent HTTP queries  
**Status:** automated · suite `launcher-qa14517-cockpit`

**Then (acceptance criteria):**

1. After confirmation exactly the selected chat is removed from the list and can no longer be retrieved. The other chat stays available with its history unchanged.

Harness: [`qa/cockpit/qa14517/journey.mjs`](../../../qa/cockpit/qa14517/journey.mjs)
