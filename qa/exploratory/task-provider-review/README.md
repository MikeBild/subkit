# Task review with provider evidence and scheduled-run identity

Run in managed Cloud Linux with Docker Compose, Chromium, OpenSSL, jq and QA Playwright installed with `npm ci --prefix qa`.

```sh
export QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}'
for mode in scheduled provider; do
  QA_REVIEW_MODE="$mode" bash qa/exploratory/installed-cockpit-positive/run.sh \
    ".runtime/task-provider-review-$mode" "$PWD/qa/exploratory/task-provider-review/run.mjs"
done
```

The provider mode uses an isolated loopback model and read-only SKU-validation receiver behind the released self-hosted permissive egress setting. The receiver returns HTTP 422 for the blank field and HTTP 200 only for the corrected SKU. It records actual requests. The deterministic model turns fixture outcomes into step assessment text. The regression verifies browser review, workflow execution steps, the receiver journal and the same task run before and after a human decision. The receiver validates a SKU without writing to a real inventory system.

The scheduled mode uses a real near-future daily Cron occurrence and standing permission approved through Cockpit. It repeats the previously reviewed schedule start as a control for a new assertion. Clicking **Looks good** on the current review must complete the scheduled run and preserve the older outstanding result. Existing task history cases cover opening past run conversations. The guide limits the task overview to the latest run and does not promise rework of an older result from that overview.

[Released Tasks guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/tasks.en.md#review-the-result)

Run `QA_REVIEW_MODE=stop-edit` with a fresh output directory to exercise both Stop controls and task editing. The member enters a slow model round from an owned task conversation. The fixture delays a real tool proposal long enough to use the controls. The receiver records the delayed checkpoint if it ever runs, and separate checkpoints for the resumed and manually restarted tasks. The task's work is read-only in a Test environment. The top Stop overlaps the existing abort case and serves as a comparison control.

The edit journey grants standing permission through Cockpit before opening the first run. It compares a title change with a goal change, checks permission, fingerprint and run state independently, and explicitly starts a new manual run after the material change. The manual start is the authorization for that attempt. It does not restore standing permission.

[Released Stop, review, and edit contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/tasks.en.md#L160-L200)

Run `QA_REVIEW_MODE=provider-recovery` in a separate output directory for temporary provider throttling. The task first dispatches a read-only Test checkpoint. The owned model endpoint then returns HTTP 429 with Retry-After. The browser observes the sleep state and independent HTTP readback identifies the task run and next check. Restoring the fixture model only changes its response behavior. The signed scheduler must resume without another operator start. A second read-only checkpoint, original run identity and human confirmation are measured independently. Both checkpoint requests must occur exactly once in this fixture. No real provider or billing account is used.

[Released provider waiting and sleep contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/tasks.en.md#L160-L168)

Run `QA_REVIEW_MODE=dst` with a fresh output directory to check task schedule planning in Chromium. An ordinary member creates explicit Berlin schedules in a London workspace. The browser displays UTC. The one-off cases save and reopen four unambiguous 03:30 dates across the spring and autumn transitions. The daily cases anchor only browser preview pages at the same dates, then save a separate daily task with real clocks. Readback uses the released CLI and HTTP API. Unsaved 02:30 gap and fold observations have no policy assertion. These tasks have no standing permission and the test checks that none has run.

[Released schedule planning contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/tasks.en.md#L62-L77)
