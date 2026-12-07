# chat-first-18-confirmed-write-runs-on-schedule-without-a-new-question

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Let a confirmed workflow that writes run on its schedule without asking again  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A workflow with a daily schedule that posts one message to the write fixture, confirmed once on its final-run card.  
**When:** Let the schedule fire twice. Then change the workflow in the chat so that it also writes to a second fixture path.  
**Read back through:** Cockpit, write fixture log and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs #1170; no second run card after turning on is target 14.11.1

**Then (acceptance criteria):**

1. Each scheduled run of the confirmed version creates one execution and one fixture write without a card or an Inbox approval
2. A workflow confirmed with “Turn on in production” shows no second run card, and its next scheduled run executes (target 14.11.1)
3. The version that adds a second write target shows one final-run card, and the second path receives no request until it is confirmed
