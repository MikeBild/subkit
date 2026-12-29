# QA-14512 design

All work stays under `qa/` (plus this note). One launcher suite `launcher-qa14512-cli` in
`qa/journeys/catalog.json`, harness in `qa/cli/qa14512/`, following the QA-14506 cli launcher (`qa/cli/qa14506/`:
release pin, server-mode Engine, signed CLI behind a recording proxy, HTTP Cockpit session for approvals, blocked
receipts and exit 77 without PostgreSQL or object storage, Engine-log check). The exploratory source the catalog
pointed at (`qa/exploratory/subscription-deliveries/journey.mjs`) stays as it is; its four checks are the starting
point, without its browser.

- `local.sh`: the QA-14506 shell, pointed at this folder.
- `journey.mjs`: bootstrap, `egress.mode: permissive` (setup, before the Engine-log window), the owner's own key, an
  invited administrator as independent reader; ports `cli`, `request`, `probe`, `session`, `receiver`, `chat`,
  `secret`, `execution`, `now`, `wait`. Receivers and the Google Chat fixture are loopback servers per case.
- `cases.mjs`: `exercise(index, ports)` does I/O only through the ports; `judge(index, seen)` is the pure verdict.
  The Google Chat contract (`chatFixture`) and the Standard Webhooks signature check (`signatureCheck`) are pure and
  live here, so the tests exercise the same code the live run uses.

Expectations come from the criteria, the Google Chat REST reference for `spaces.messages.create` (`requestId`,
`messageReplyOption`), the Standard Webhooks signature scheme (space-separated `v1,` signatures, HMAC-SHA256 over
`id.timestamp.body`), the CLI reference (`subscriptions create|delete`, `subkit-cli.md`) and the OpenAPI
`UpdateSubscriptionBody` (`secret`, `rotating_secret`). The CLI has no flag for `rotating_secret`, so the key
changes go over HTTP; creation, deletion and runs go through the signed CLI where the criteria name it.

Observed on main: a new subscription also receives `execution.succeeded` events of runs that finished before it
existed. No criterion of these journeys covers that, so the verdicts count the case's own events (and, for the
removed receiver, any delivery after the delete) and reconcile the HTTP delivery history with the receiver.

## Tests

- `qa/runner/qa14512.test.mjs`: catalog registration and `--only` selection (AC-1..AC-5), English journey text,
  the fixture contract, the signature check, and `exercise` + `judge` against an in-memory Engine, CLI, receivers
  and the real fixture, with one fault per part of each criterion (requestId dropped, reply option dropped, 404
  recorded as success, delete that keeps delivering, deleted subscription still readable, sibling stopped, overlap
  with one signature, promotion that keeps the old key) and a backlog that must not change the verdict.
- `qa/runner/qa14512-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a blocked
  receipt and exits 77 (edge case).

## Parts

One part.
