# QA-14510 chat composer journeys

Launcher suite `launcher-qa14510-cockpit` (`qa/journeys/catalog.json`):

- `chat-composer-discover-staged-file-on-focus`
- `chat-composer-keeps-private-handoff-with-its-owner`
- `chat-composer-reject-stale-selection-atomically`
- `chat-composer-rejects-oversized-attachment-without-creating-file`

```sh
bun qa/runner/cli.ts run --target main --only chat-composer-discover-staged-file-on-focus
bun qa/runner/cli.ts run --target main --only chat-composer-keeps-private-handoff-with-its-owner
bun qa/runner/cli.ts run --target main --only chat-composer-reject-stale-selection-atomically
bun qa/runner/cli.ts run --target main --only chat-composer-rejects-oversized-attachment-without-creating-file
```

`local.sh` is the QA-14505 launcher shell. It starts one server-mode Engine from the release pin through
`qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a
loopback `DATABASE_URL`), `QA_EXTERNAL_OBJECT_STORAGE_*` and the Playwright Chromium. A missing or
unreachable dependency writes a blocked verdict per selected journey and exits 77.

`journey.mjs` bootstraps one synthetic workspace and allows workspace Egress as fixture setup (the
documented way to download a file's bytes with an API key without a question). Every member it invites
has two API keys: one acts, the other reads back. Cockpit steps run in Chromium, signed in with an API
key; the browser is the full Chromium in its new headless mode, because the headless shell reports every
tab as focused.

1. Focus: the member opens the chat, a second tab takes the focus, a file is staged over HTTP and the
   chat tab is focused again. The Cockpit must read the composer again and offer exactly the new chip;
   the reader key must list exactly that pending id and download identical bytes.
2. Private handoff: member A stages a file. Member B opens the chat in a fresh session (the Cockpit's
   own composer read and its chips) and reads the composer over HTTP: nothing pending. B's removal and
   claim of A's id must answer `404`, and B's conversation stays empty. A still sees the entry over
   HTTP and in a fresh Cockpit session, claims it and downloads identical bytes.
3. Stale selection: two files are staged and one is removed. A claim of the live and the removed id
   must answer `404` with the composer and the conversation unchanged, read with the second key and in
   a fresh Cockpit session on the conversation. The corrected claim of the live id must attach exactly
   that file and empty the composer, read with the second key and in the reloaded Cockpit.
4. Oversized attachment: one file waits. An upload of 5 MiB + 1 byte must answer `413` and change
   neither the composer nor the member's stored file ids; an upload of exactly 5 MiB must be accepted and
   download byte for byte; a fresh Cockpit session must offer both files, newest first.

`cases.mjs` holds the criteria and the pure verdicts against the catalog criteria and
`apps/engine/src/http/reference/reference-files-results-signals.en.md` ("Files for your next chat
message"). The Engine-log check is `qa/cockpit/qa14475/verify.py`: every HTTP call the journey claims must
be in the Engine log; Cockpit requests are counted.

The older Docker harness `qa/exploratory/chat-composer-handoff/` covers the same behaviour on a Compose
release and stays as it is.
