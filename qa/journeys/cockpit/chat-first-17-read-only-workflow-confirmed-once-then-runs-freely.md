# chat-first-17-read-only-workflow-confirmed-once-then-runs-freely

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Confirm a read-only workflow once and run it later without another question  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Fresh workspace with a users API connector. The mock plan prepares a read-only workflow with a daily schedule that reads users and writes nowhere.  
**When:** Confirm the final-run card. Then start the workflow again from the chat, with “Run” on the workflow page, and let the schedule fire once.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs #1170 (final-run card)

**Then (acceptance criteria):**

1. The final-run card of the read-only workflow asks for one confirmation even though it writes nothing
2. A run started from the chat after the confirmation shows no card and creates one execution
3. A run started with “Run” on the workflow page and the scheduled run each create an execution without a card or an Inbox approval
