# chat-first-10-audit-shows-approval-from-first-turn

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find the approval of the first turn in the audit trail  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Journey chat-first-01 saved and activated a workflow.  
**When:** Open Audit, filter for approvals, open the entry and jump to the workflow.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness · approval_source ships with #1170

**Then (acceptance criteria):**

1. The timeline groups entries by day with kind icons and filter chips with counts
2. The approval entry shows its effects and how it was confirmed: click, typed reply or workspace rule (approval_source)
3. Jumps lead to the workflow and to the conversation
