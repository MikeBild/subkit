# workspace-admin-snoozes-and-restores-an-entry-in-step

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The administrator can defer and restore connector incidents and verify each action.  
**Status:** automated · suite `launcher-workspace-admin-snoozes-and-restores-an-entry-in-step`

**Then (acceptance criteria):**

1. After each change, the Inbox shows the active connector rows, and MCP lists each incident as active or snoozed. The intake counter counts every active Inbox row, so deferring a connector lowers it by one and restoring it raises it again (owner decision of 2026-12-24 in #1703, supersedes #1353).
2. The API defers and restores the first incident. For the second, Show again tomorrow confirms the selection and sets the deadline to 08:00 the following day in the browser’s local time. Restoring it through the API makes it visible again.
3. On releases with the historical Overview, the Snoozed section supports Show again and the connector action offers a three-hour snooze.
4. A 31-day snooze is refused without changing the state. Four successful audit events must match the two incident keys and the four request traces.
