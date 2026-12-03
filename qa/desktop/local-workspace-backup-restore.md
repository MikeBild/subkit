# Restore a local workflow and its run history on macOS

Acceptance case `next-desktop-create-and-restore-local-backup` for signed SubKit Desktop v12.1.6. This procedure is ready for a native operator or an AX driver. Its execution status is **pending**.

## Fixture

Use an ephemeral macOS 15 arm64 account and the release resolver and verified application bundle from the [native batch](README.md). Launch its native UI with the account in the foreground. Select **Only on this Mac**, choose a new unsynced local data folder, enter a synthetic display name and select **Set up later** for AI access. Observe the local Cockpit and the running local workspace before proceeding. An inaccessible desktop or a missing setup control is an inconclusive environment result.

Use a deterministic workflow without a model or external connector. Give it a unique name for the run and make its output a constant, initially `before-backup`. Record the name, workflow ID, run IDs, timestamps and outputs in the private QA evidence. Keep local account paths, credentials and workspace contents out of the report.

## Native actions and independent checks

| Stage | Action | Evidence to retain |
| --- | --- | --- |
| Baseline | Save the workflow and run it once to completion. Open the finished run in Cockpit. | Workflow ID and the ID and output of run A. Capture the initial backup list separately. |
| Backup | In the native app open **Settings → Local workspace → Backups → Create backup**. Wait for the new entry and record its identifier or displayed date and time. | The new manual backup can be distinguished from every baseline entry. |
| Later state | Change the same workflow's constant to `after-backup`, save and run it again. | Run B is distinct from A. Its reopened result shows `after-backup`. |
| Restore | In native Settings choose **Restore** on the manual backup recorded above. Confirm the disposable workspace and wait for the local workspace to become usable. | The action was applied to that backup. Capture visible errors and timestamps. |
| Reopen | Quit the app and launch the same signed bundle against the same disposable profile. Reopen the workflow and its history. | The same workflow ID has the baseline definition. Reopened run A still shows `before-backup`. Run B is absent from the fully inspected unfiltered history of this fixture. A new execution returns `before-backup`. |
| Automatic backup | Reopen the native backup list after restore and compare it with the list captured immediately before restore. | A distinct automatically created pre-restore backup exists in addition to the selected manual backup. If the UI does not distinguish its identity or provenance, retain the observation as inconclusive. |

Immediately before **Restore**, refresh the list and capture the backup identities and their displayed times again. Close the app and discard the disposable runner account or VM after collecting sanitized evidence.

## Result

A successful run requires both the reopened workspace checks and the independently reopened backup list. Record a product discrepancy against a specific observed expectation. If the preconditions or readback cannot be observed, record the affected check as inconclusive and preserve completed steps. Attach release identity, native job/run, attempt, UTC times and sanitized observations with the eventual report. Keep the pending case outside the executed catalog until reviewed.

[Release instructions for a local workspace](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/subkit-desktop.en.md)


## Focused hosted prerequisite

The reviewed manual workflow accepts `batch_release=v12.1.6`, `batch_reviewed=true` and `local_workspace_only=true`. This mode launches the verified app on the hosted VM, uses the existing guarded AX driver, and verifies the visible folder belongs to the new profile before advancing. It skips AI setup. Independent HTTP readiness is attempted only on the port recorded inside the owned local workspace. The driver does not create credentials, extract launcher secrets or mutate a backup. The backup acceptance case remains pending until the ordinary workspace provides a supported authenticated fixture and readback path.

After a normal owner signs in and issues a personal API key through API access in
the disposable local Cockpit, the independent readback helper can verify the
operator-driven native workflow steps. Use fixture slug `native-backup-fixture`.
Save the transform result as `{"result_markdown":"before-backup"}` and later
`{"result_markdown":"after-backup"}`. Run the helper after each successful
execution, with `QA_NATIVE_FIXTURE_API_KEY` supplied privately to its process:

```sh
python3 qa/desktop/local-backup-history.py before "$profile" "$receipt" "$workflow_id" "$run_a"
python3 qa/desktop/local-backup-history.py later "$profile" "$receipt" "$workflow_id" "$run_b"
python3 qa/desktop/local-backup-history.py restored "$profile" "$receipt" "$workflow_id" "$new_run"
```

The helper is read-only and checks exact release, workflow and version identity,
persisted output and complete fixture history. The archive identity and automatic
pre-restore backup still require the native Settings observations in the table.
