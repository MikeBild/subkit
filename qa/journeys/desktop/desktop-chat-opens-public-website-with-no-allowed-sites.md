# desktop-chat-opens-public-website-with-no-allowed-sites

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The chat opens a public website on the Mac without an allowance  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** The Engine of the release pin runs from the subject's assets on its own PostgreSQL with a scripted OpenAI-compatible model endpoint; the real SubKit Desktop runner bundle from the subject's assets (subkit-desktop-runner.cjs) runs as a desktop device of the person with personal use on, no allowed website and a fake agent-browser tool that shows a synthetic page.  
**When:** With personal use on and no allowed website, ask the chat to open https://example.com.  
**Read back through:** Black-box launcher suite: Engine HTTP API (chat cards, GET /v1/devices), the scripted model endpoint's recorded requests, the fake browser tool's call log, the runner's messages to the Desktop app and SQL on the Engine database  
**Status:** automated · suite `launcher-qa14476-desktop-chat`

**Then (acceptance criteria):**

1. A public https website opens without an allowance or ask.
2. The allowances stay unchanged.

Harness: [`qa/desktop-chat-blackbox/browser-cases.mjs`](../../../qa/desktop-chat-blackbox/browser-cases.mjs)
