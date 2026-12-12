# chat-first-08-note-edit-preview-use-in-chat

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Write a note and use it in the chat  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Empty knowledge library.  
**When:** Create a note in the Markdown editor (Bearbeiten │ Geteilt │ Vorschau), save it, mention it with @ in the chat; upload a file and send an image in the chat.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The editor offers Bearbeiten, Geteilt and Vorschau with a format toolbar and word count
2. The saved note is found with @ in the composer and cited in the answer
3. The uploaded file and the pasted image are attached to the conversation
