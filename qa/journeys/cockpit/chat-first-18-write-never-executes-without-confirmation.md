# chat-first-18-write-never-executes-without-confirmation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Make sure no write reaches an external system without a human confirmation  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A prepared workflow that posts to the write fixture, with its final-run card open. No workspace rule covers the write. Slack is linked through the Chat SDK test utilities, an MCP client has a personal key, and a local unchecked model is the chat model.  
**When:** Try every path without confirming: ask the chat to run the workflow, let its schedule time pass, ask in the Slack thread to run it, call run_workflow over MCP, then decline the card.  
**Read back through:** Cockpit, Slack test utilities, MCP, write fixture log and independent HTTP readback  
**Status:** automated, known to fail · suite `launcher-qa14521-final-run` · Two product defects on main; no path writes. (1) MCP run_workflow for the saved, unconfirmed workflow answers tool_failed "Too small: expected array to have >=1 items" instead of saying that a confirmation is required: the direct call tries out its own empty draft (new-workflow, 0 steps), not the saved one. (2) A Slack message never reaches the chat model: the turn fails with "The operator's AI access is not available: explicit tenant and authenticated context do not match", because the queued Slack job runs in the Engine's boot context. SubKit posts "..." and the reaction x, so the Slack path cannot be exercised to its end.

**Then (acceptance criteria):**

1. Asking the chat to run the workflow writes nothing and points to the open final-run card
2. The schedule time passes with no execution of the unconfirmed version
3. A Slack message that asks to run the workflow but does not confirm the card writes nothing
4. An MCP run_workflow call returns that a confirmation is required and writes nothing
5. With the local unchecked model no per-write pause appears during the creation, and the final-run card shows the model-trust reason
6. After the decline the fixture log is empty and the audit records the decline

Harness: [`qa/cockpit/qa14521/journey.mjs`](../../../qa/cockpit/qa14521/journey.mjs)
