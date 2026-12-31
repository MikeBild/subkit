# QA-14517 design

All changes stay under `qa/`, plus this design note and the lower German-text budgets that the
translation frees (`.factory/rules.md`). No product code changes. One run, no part plan.

## Components and edges

One launcher suite, `launcher-qa14517-cockpit`, in `qa/cockpit/qa14517/` runs both journeys on one
server-mode Engine with the built-in mock LLM. It follows the accepted QA-14511 cockpit suite:

- `local.sh` (shell): the QA-14511 launcher shell unchanged except for its directory. `qa/lib/launcher.sh`
  starts the signed Engine from `qa/coverage/release-pin.json` on the Compose PostgreSQL/MinIO or, without
  Docker, on `QA_EXTERNAL_DATABASE_URL` and `QA_EXTERNAL_OBJECT_STORAGE_*`, isolates its runtime and tears it
  down. The QA-14473 readiness probes and a Chromium check write one blocked verdict per selected journey and
  exit 77.
- `journey.mjs` (imperative shell): bootstraps one synthetic workspace, invites the members (an acting key and
  a separate read-back key each), runs the selected journeys and writes `attempt.json`. Every HTTP call it
  makes is claimed there; Cockpit steps run in Chromium contexts signed in with an API key. It replaces the
  exploratory scripts `qa/exploratory/chat-delete/journey.mjs` and the personal-search goal of
  `qa/exploratory/conversation-workspace/journey.mjs` as the journeys' catalog `source`; both stay as they are.
- `cases.mjs` (functional core): the criteria and one pure verdict per journey (`judgeDeleteSelected`,
  `judgeOwnThreadSearch`).
- Engine-log check: `qa/cockpit/qa14475/verify.py`, unchanged.

Journey 1's German catalog text (persona, goal, given, action, channel, criterion, readback) and journey 2's
German goal are translated with the approved spec's wording.

## Journeys, expectations and the independent read-back

Expected behaviour comes from the catalog criteria and `who-can-read-a-conversation.en.md`: a conversation
belongs to the person who started it and is not visible to other members; SubKit answers a conversation you
cannot read as if it did not exist; a link to a deleted conversation answers "not found"; a search in the
list never finds conversations you cannot read.

1. `chat-member-delete-selected-conversation-preserving-sibling`: two similarly named chats started in the
   Cockpit; the draft is deleted through the chat menu and its dialog. Verdict: the dialog names exactly the
   draft; the Cockpit's own `DELETE` targets it and succeeds; the list drops it and keeps the sibling; the
   read-back key gets 404 for it, does not list it, lists the sibling with the same title, message ids and
   text; a fresh Cockpit session lists and shows the sibling and neither retrieves nor shows the draft.
2. `chat-member-find-own-thread-among-identical-peer-titles`: two members, each with a Cockpit chat renamed
   to the same title and a similarly titled distractor. Verdict per member: the Cockpit's own search for the
   exact title in a fresh session answers exactly their own id, the list shows one result that reopens their
   own messages without the peer's; over HTTP with the read-back key `owner=me&q=` and `q=` return exactly
   the own id, the own thread keeps its message ids and text, and the peer's thread answers 404.

A step that throws fails its journey with the step name; a setup failure blocks every selected journey. A
journey that exposes a product defect on `main` is registered `known-failing` with the defect in `reason`;
both pass on `main` and are `automated`.

## Tests

`qa/runner/qa14517.test.mjs`: catalog registration and `--only` selection per journey, English catalog text
that keeps the spec's criteria, one fault per checked behaviour for both verdicts, and the blocked
environment (no database: exit 77 and one blocked verdict per selected journey). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL and S3.
