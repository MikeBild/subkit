# QA-14517 cockpit journeys

Launcher suite `launcher-qa14517-cockpit` (`qa/journeys/catalog.json`):

- `chat-member-delete-selected-conversation-preserving-sibling`
- `chat-member-find-own-thread-among-identical-peer-titles`

```sh
bun qa/runner/cli.ts run --target main --only chat-member-delete-selected-conversation-preserving-sibling
bun qa/runner/cli.ts run --target main --only chat-member-find-own-thread-among-identical-peer-titles
```

`local.sh` is the QA-14511 launcher shell. It starts one server-mode Engine with the built-in mock LLM
from the release pin through `qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL`
(the runner derives it from a loopback `DATABASE_URL`), `QA_EXTERNAL_OBJECT_STORAGE_*` and the Playwright
Chromium. A missing or unreachable dependency writes a blocked verdict per selected journey and exits 77.

`journey.mjs` bootstraps one synthetic workspace. Every member it invites has two API keys: one acts in the
Cockpit, the other reads back over HTTP. Cockpit steps run in Chromium, signed in with an API key. Chats are
started in the Cockpit composer, answered by the bundled mock and renamed through the chat menu.

1. Delete the selected chat: the member starts "Dispatch handoff <run> draft" and "Dispatch handoff <run>
   final", opens the draft, chooses **Delete** in the chat menu and confirms the dialog. The dialog must name
   exactly the draft, the Cockpit's own `DELETE` must hit the draft and succeed, and the list must drop the
   draft and keep the final chat. Read back with the second key: the draft answers 404 and is not listed, the
   final chat is listed with the same title and the same message ids and text. A fresh Cockpit session must
   list and show the final chat and must not retrieve or show the draft.
2. Find your own thread: two members each start a chat and rename it to the same "Shared dispatch label
   <run>"; each also has a similarly titled empty conversation. In a fresh Cockpit session each member types
   the exact title into the conversation search: the Cockpit's own search must answer exactly their own thread
   id, the list must show one result, and the result must reopen their own messages without the peer's. Read
   back with the second key: `GET /v1/conversations?owner=me&q=<title>` and `?q=<title>` return exactly the
   own id, the own thread keeps its message ids and text, and the peer's thread answers 404.

`cases.mjs` holds the criteria and the pure verdicts (`judgeDeleteSelected`, `judgeOwnThreadSearch`) against
the catalog criteria and `who-can-read-a-conversation.en.md` (private by default, another person's
conversation answers as if it did not exist, a search never finds conversations you cannot read). The
Engine-log check is `qa/cockpit/qa14475/verify.py`: every HTTP call the journey claims must be in the Engine
log; Cockpit requests are counted.
