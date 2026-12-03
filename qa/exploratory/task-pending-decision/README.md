# Task decisions across pause and administrative stop

Use managed Cloud Linux with Chromium, Playwright, Docker Compose and the published release resolver. Set `QA_RELEASE` to verified v12.1.6 release metadata and run:

```sh
bash qa/exploratory/installed-cockpit-positive/run.sh /absolute/empty/evidence \
  "$PWD/qa/exploratory/task-pending-decision/journey.mjs"
```

The launcher verifies the signed Engine, CLI and Compose artifacts. In a disposable workspace the harness seeds a member-owned task and a read-only checkpoint workflow. A loopback OpenAI-compatible fixture chooses the first-party decision tool. The checkpoint receiver journals the selected queue. The test uses owner and administrator browser sessions for the task actions, separate task and run API readbacks, and receiver journal comparisons. Only synthetic data is used.

The expected behavior comes from the released Tasks guide sections **Follow a run and step in**, **Pause, change and delete**, and the Administrator role contract. A paused task holds its original run. Resume and answer should let the original run continue. Stopping the other person's pending run should leave it aborted and stop the checkpoint from executing. The negative observation is bounded to the recorded window.
