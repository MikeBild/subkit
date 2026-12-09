# chat-first-07-chat-dock-and-form-make-same-change

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Make the same change through the chat dock and through the form  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A saved workflow.  
**When:** On the workflow page, ask the chat dock (with @workflow) for a change; then make the same change in the form.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Every page has a chat dock that carries the page context
2. The chat path and the form path produce equal workflow definitions
3. ⌘K lists “… im Chat” first
