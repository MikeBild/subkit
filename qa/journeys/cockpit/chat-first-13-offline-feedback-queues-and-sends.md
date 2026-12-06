# chat-first-13-offline-feedback-queues-and-sends

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Report a problem while SubKit is unreachable  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Signed in to the Cockpit; the browser then loses the connection to SubKit.  
**When:** Open “Report a bug”, describe the problem and send while offline; reopen the dialog; reconnect.  
**Read back through:** Cockpit, browser network and independent HTTP readback  
**Status:** automated · suite `chat-first`

**Then (acceptance criteria):**

1. While offline, sending confirms “Gespeichert. Die Meldung geht raus, sobald SubKit erreichbar ist” and nothing reaches the engine
2. Reopening the dialog shows one report waiting
3. After reconnecting the report is sent exactly once (one 201) and one intake item carries the marker

Harness: [`qa/chat-first/support-fallback.journey.ts`](../../../qa/chat-first/support-fallback.journey.ts)
