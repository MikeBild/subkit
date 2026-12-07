# chat-first-18-write-never-executes-without-confirmation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Make sure no write reaches an external system without a human confirmation  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A prepared workflow that posts to the write fixture, with its final-run card open. No workspace rule covers the write. Slack is linked through the Chat SDK test utilities, an MCP client has a personal key, and a local unchecked model is the chat model.  
**When:** Try every path without confirming: ask the chat to run the workflow, let its schedule time pass, type “ja” in the Slack thread, call run_workflow over MCP, then decline the card.  
**Read back through:** Cockpit, Slack test utilities, MCP, write fixture log and independent HTTP readback  
**Status:** spec only, waiting for a harness · The write gate is on main; the Slack final run and the model-trust reason are target 14.11.1

**Then (acceptance criteria):**

1. Asking the chat to run the workflow writes nothing and points to the open final-run card
2. The schedule time passes with no execution of the unconfirmed version
3. A typed “ja” in the Slack thread saves the draft only and writes nothing (valid until 14.11.1)
4. An MCP run_workflow call returns that a confirmation is required and writes nothing
5. With the local unchecked model no per-write pause appears during the creation, and the final-run card shows the model-trust reason (target 14.11.1)
6. After the decline the fixture log is empty and the audit records the decline
