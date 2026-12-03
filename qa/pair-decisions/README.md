# Paired workflow approval decisions

Run on Managed Cloud using the signed release launcher.

```sh
npm ci --prefix qa
QA_FIRST_PARTY_DIAGNOSTICS=1 QA_RELEASE_TAG=v12.1.6 \
  bash qa/task-budget/run.sh /path/to/empty-report pair-decisions
```

Two disposable people sign in through Cockpit. The HTTP requests use the
authenticated browser sessions and the documented pair-approval routes. A
separate session reads each decision back, and the HTTP execution detail
verifies the synthetic stock-note result after valid approval. The expiry
case waits for the recorded expiry on the actual runtime clock. The decline
case repeats the existing `persona-human-reviewer` control.

[Release contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/reference-pair-invites-pause.en.md#pair-approval)
