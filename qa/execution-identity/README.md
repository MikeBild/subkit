# Execution attribution on signed SubKit

Run in managed Linux with the existing disposable signed Engine launcher.

```sh
QA_FIRST_PARTY_DIAGNOSTICS=1 QA_RELEASE_TAG=v12.1.6 \
  bash qa/task-budget/run.sh /path/to/empty-report execution-identity
```

Set `QA_IDENTITY_CASE=parent` or `QA_IDENTITY_CASE=schedule` for a focused run. The operator, task owner, approving admin and audit reviewer have separate synthetic browser sessions. HTTP readbacks use the reviewer or task owner's separately authenticated requests. The standing permission is granted from the admin's real Cockpit controls. The one-time schedule uses a future UTC instant on the worker's live clock. Transform workflows have no external effects. The task-budget provider's scheduled tool choice is enabled only in this mode.

The assertions follow the [tagged execution identity guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/execution-identity-and-permission.en.md). Captures distinguish the grant record, execution caller and audit actors. A prerequisite failure is inconclusive.
