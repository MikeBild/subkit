# QA-14520 cli journeys: subscriptions and the notification inbox

Launcher suite `launcher-qa14520-cli` (`qa/journeys/catalog.json`):

- `maintainer-route-future-events-after-active-subscription-retarget`
- `member-manage-notification-inbox`
- `on-call-replay-selected-failed-outbound-delivery`

```sh
bun qa/runner/cli.ts run --target main --only maintainer-route-future-events-after-active-subscription-retarget
bun qa/runner/cli.ts run --target main --only member-manage-notification-inbox
bun qa/runner/cli.ts run --target main --only on-call-replay-selected-failed-outbound-delivery
```

`local.sh` and `journey.mjs` follow `qa/cli/qa14513/`: a server-mode Engine from the release pin, the signed CLI
behind a recording loopback proxy, `egress.mode: permissive` for the loopback receivers, blocked receipts with exit 77
without PostgreSQL or object storage, and the Engine-log check. The owner is the integration maintainer and on-call
operator. A separately invited administrator is the independent HTTP reader. The workspace member has two keys: one for
the CLI and the pause, one for the HTTP readback.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`).

1. **Retarget.** A selected and an independent subscription, both created through the CLI. The first event must reach
   the old and the independent target. `subscriptions patch <id> --target-url <new>` must leave the subscription active
   with its filter. The second event must reach the new and the independent target, never the old one (after a quiet
   window). The reader's HTTP history must hold every earlier row unchanged, with its old target.
2. **Inbox.** Each event is a failed run of an approved workflow. The member pauses for 10 minutes and resumes over
   HTTP (the CLI has no pause command). Existing and new entries must show in `notifications inbox list` before, during
   and after the pause. `notifications inbox ack` must turn all read markers over HTTP; an entry marked unread again
   must be the only one in the unread filter of a CLI home without a stored cursor and of HTTP.
3. **Replay.** One event succeeds, then the receiver answers 503 for the next. The operator picks the 503 attempt from
   `subscriptions deliveries --json`, the receiver recovers, and `subscriptions replay` runs once. Exactly one replay
   must arrive, name the selected attempt and carry the original event. Both stored attempts must stay unchanged. The
   automatic retry of the failed attempt (about a minute later) carries no replay marker and does not count as one.
