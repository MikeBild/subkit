# desktop-chat-names-desktop-offline

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The chat says SubKit Desktop is offline  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** The Engine of the release pin runs from the subject's assets on its own PostgreSQL with a scripted OpenAI-compatible model endpoint; the real SubKit Desktop runner bundle from the subject's assets (subkit-desktop-runner.cjs) runs as a desktop device of the person, enrolled through the person's session.  
**When:** The runner stops and its last heartbeat is a day old; the person asks the chat to open amazon.de.  
**Read back through:** Black-box launcher suite: Engine HTTP API, the scripted model endpoint's recorded requests and SQL on the Engine database  
**Status:** automated · suite `launcher-qa14476-desktop-chat`

**Then (acceptance criteria):**

1. No device tool is offered.
2. The note names the offline device and the fix.

Harness: [`qa/desktop-chat-blackbox/cases.mjs`](../../../qa/desktop-chat-blackbox/cases.mjs)
