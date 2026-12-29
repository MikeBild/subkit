# QA-14511 chat composer journeys

Launcher suite `launcher-qa14511-cockpit` (`qa/journeys/catalog.json`):

- `chat-composer-remove-one-pending-entry-without-deleting-original`
- `chat-composer-restage-renews-without-duplicate`

```sh
bun qa/runner/cli.ts run --target main --only chat-composer-remove-one-pending-entry-without-deleting-original
bun qa/runner/cli.ts run --target main --only chat-composer-restage-renews-without-duplicate
```

`local.sh` is the QA-14510 launcher shell. It starts one server-mode Engine from the release pin through
`qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a
loopback `DATABASE_URL`), `QA_EXTERNAL_OBJECT_STORAGE_*` and the Playwright Chromium. A missing or
unreachable dependency writes a blocked verdict per selected journey and exits 77.

`journey.mjs` bootstraps one synthetic workspace and allows workspace Egress as fixture setup (the
documented way to download a file's bytes with an API key without a question). Every member it invites
has two API keys: one acts, the other reads back. Cockpit steps run in Chromium, signed in with an API key.

1. Remove one: the member stages `keep.txt` and `discard.txt` over HTTP, opens the Cockpit chat and clicks
   the remove button of the `discard.txt` chip. The Cockpit's own removal of exactly that entry must
   succeed and the composer must keep offering `keep.txt`. The second key must list only the `keep.txt`
   entry, both original files must still be in the member's files and download with identical bytes, and
   a fresh Cockpit session must offer only `keep.txt`.
2. Restage: the member stages `reusable.txt`, claims it into a new conversation, then stages the same file
   id (`{"$file": ...}`) again and, 1.5 seconds later, once more. Both stages must name the same file and the
   same pending id, and the second expiry must be later than the first and 24 hours after the second stage.
   The second key must list exactly one pending entry with the renewed expiry, the conversation must still
   hold exactly the file with identical bytes, and a fresh Cockpit session must offer one chip.

`cases.mjs` holds the criteria and the pure verdicts against the catalog criteria and
`apps/engine/src/http/reference/reference-files-results-signals.en.md` ("Files for your next chat
message"). The Engine-log check is `qa/cockpit/qa14475/verify.py`: every HTTP call the journey claims must
be in the Engine log; Cockpit requests are counted.

The older Docker harness `qa/exploratory/chat-composer-handoff/` covers the same behaviour on a Compose
release and stays as it is.
