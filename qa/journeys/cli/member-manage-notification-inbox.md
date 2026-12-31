# member-manage-notification-inbox

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pause notifications and manage the inbox  
**Who:** Workspace member  
**Given:** Isolated workspace. Inbox and pause state are checked; push notifications and desktop banners are outside the test.  
**When:** Pause and resume notifications, read new and existing entries and check the read status.  
**Read back through:** CLI and HTTP  
**Status:** automated · suite `launcher-qa14520-cli`

**Then (acceptance criteria):**

1. Entries stay visible; the pause state and the read markers can be retrieved independently.

Harness: [`qa/cli/qa14520/cases.mjs`](../../../qa/cli/qa14520/cases.mjs)
