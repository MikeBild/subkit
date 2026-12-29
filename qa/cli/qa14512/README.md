# QA-14512 cli journeys

Launcher suite `launcher-qa14512-cli` (`qa/journeys/catalog.json`):

- `integration-google-chat-retry-request-id-keeps-one-message`
- `integration-google-chat-strict-reply-fails-without-new-thread`
- `integration-outbound-delete-ends-delivery-keeps-sibling`
- `integration-outbound-overlap-signing-key-rotation`

```sh
bun qa/runner/cli.ts run --target main --only integration-google-chat-retry-request-id-keeps-one-message
bun qa/runner/cli.ts run --target main --only integration-outbound-overlap-signing-key-rotation
```

`local.sh` is the QA-14506 launcher shell: it starts a server-mode Engine from the release pin through
`qa/lib/launcher.sh` and prepares the signed Linux CLI of the subject (`qa_launcher_prepare_cli`, version and
digest checked). Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes a blocked receipt
and exits 77. The Engine's request log is checked against the requests the journey made (`qa/mcp/qa5/verify.py`).

`journey.mjs` bootstraps the workspace and, during setup, sets the documented self-hosted `egress.mode:
permissive` (`run-the-engine.en.md`), so the Engine reaches the journey's loopback receivers and fixture. The owner
(an administrator, the integration maintainer) acts over HTTP and through the signed CLI with a key of their own;
the CLI talks to a loopback proxy that claims every CLI request in `attempt.json`. A separately invited
administrator is the independent reader over HTTP and through their own signed CLI. Each case gets its own
loopback servers, closed after the case:

- **Webhook receivers** answer 204 and record every delivery with its raw body and the Standard Webhooks headers.
  The case verifies the signatures itself (`signatureCheck`: HMAC-SHA256 over `id.timestamp.body`, one `v1,`
  token per key).
- **The Google Chat REST fixture** (`chatFixture` in `cases.mjs`) follows `spaces.messages.create`: bearer token,
  `requestId` answers the message it created first in the same space, `REPLY_MESSAGE_OR_FAIL` to an unknown thread
  answers 404 `NOT_FOUND`, errors are `{error: {code, status, message}}`. Its journal and messages are the
  provider-side read-back.

Signing secrets, the fixture's bearer token, one-time key values, invitation tokens and session cookies are withheld
from every receipt; signature bytes and raw bodies are not written either.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`). Workflows are
approved through the owner's Cockpit session.

1. **Google Chat retry.** A connector from the built-in `google-chat` template points at the fixture. A workflow
   with one request step sends `requestId=qa14512-request-0001`; it is approved for two runs and run twice through
   `workflows run`. Both runs must succeed; each send step, reopened over HTTP, must show the original message, and
   each run reopens through the reader's `executions get`. The fixture must have received two authenticated
   requests with that requestId, both answered with the first message, and hold exactly one message.
2. **Strict reply.** The same operation with `messageReplyOption=REPLY_MESSAGE_OR_FAIL`, first to a missing
   thread, then to the fixture's known thread (one workflow each, one run each, through `workflows run`). The first
   run must be failed over HTTP and in `executions get`, its send step failed with the 404 named, the fixture must
   have answered exactly one request 404 `NOT_FOUND` and hold no message. The reply to the known thread must
   succeed with one message in that thread.
3. **Delete keeps the sibling.** Two subscriptions on `execution.succeeded`, created through `subscriptions
   create`, each to its own receiver. Both must receive the first event. `subscriptions delete` must print
   `deleted`, the reader's `GET /v1/subscriptions/{id}` must answer 404 `not_found` and the sibling stays active.
   Of two more events the removed receiver must get none (and no delivery at all after the delete); the sibling
   must get each once, and its HTTP delivery history must hold one success per delivery its receiver got.
4. **Signing-key rotation.** One subscription created through the CLI with the current key. One event before
   rotation, one after `PATCH {rotating_secret: next}` (overlap), one after `PATCH {secret: next, rotating_secret:
   null}` (promotion). The receiver must verify just the current key, both keys, and just the promoted key; each
   event arrives once and the HTTP delivery history holds a success per delivery.

A subscription may also receive `execution.succeeded` events of runs that finished before it existed (observed on
main: the Google Chat runs of cases 1 and 2 reached the subscriptions of case 3). The verdicts therefore count the
case's own events and compare the history with what the receiver got. Every fixture subscription is deactivated
after its case.
