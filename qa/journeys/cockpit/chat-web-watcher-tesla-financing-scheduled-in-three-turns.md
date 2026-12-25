# chat-web-watcher-tesla-financing-scheduled-in-three-turns

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Turn a daily Tesla 0% financing question into a saved, scheduled watcher without supplying contracts  
**Who:** Workflow author  
**Given:** Fresh SubKit signed in to the Cockpit, an OpenAI AI connection that offers web search and a Gmail connector backed by a synthetic mailbox.  
**When:** Ask the chat: "Daily at 09:00: Does Tesla Germany offer 0% financing on a new Model Y? If so, email me at watcher@example.com." Answer at most two follow-up turns and confirm the final-run card.  
**Read back through:** Cockpit chat and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs a model that offers web search and a contract-faithful Gmail fixture; the recipe, its save validation and the capability gap are covered by product tests (UI-26, #1094)

**Then (acceptance criteria):**

1. The saved workflow has a schedule trigger at 09:00 and is reached in at most 3 user turns
2. The definition combines web_search, a filter transform, notify_once and the Gmail send as commit_after, with empty_result_ok true
3. The chat asks for no endpoint or response contract of the AI or Gmail connector
