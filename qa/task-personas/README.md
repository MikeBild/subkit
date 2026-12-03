# Task planner and human reviewer QA

Run on managed Cloud Linux with Docker Compose, Node, the QA Playwright dependency, and Chromium. This shard verifies the signed v12.1.6 manifests and Linux engine digest, runs the Cockpit embedded in the released engine, and cleans its disposable Compose project on exit.

```bash
bash qa/task-personas/run.sh /tmp/subkit-task-personas
bash qa/task-personas/run.sh /tmp/subkit-task-review review
```

Each output directory must be empty. Use `plan`, `cancel-edit`, `review`, or `retry` to rerun one goal from a fresh stack. The planner is a Member and the reviewer is a separate Admin. HTTP seeds the workspace and users. Playwright drives every task write, run start, abort, and review through visible controls. Independent API reads verify saved revisions, scope, run state, conversation output, and audit history. One negative HTTP control checks the documented browser-only completion boundary.

The manual Tasks form takes numbered instructions as goal text and generates one structured assessment step with the explicit done condition. The type under test is a manually started goal-based Task with no schedule. The UI may display the production environment when the task has no bound resources. The task begins only when the operator starts it. The loopback OpenAI-compatible fixture scripts the model output; its recorded output tests product handling rather than model reasoning. There are no bound workflows, tools from connectors, or web access. Screenshots mask form values and synthetic account addresses. The provider transcript contains operation names only. Repeated fresh sign-ins can hit the login cooldown. The runner honors Retry-After and tries the sign-in once more.

## Result rework and withdrawal

Run `bash qa/task-personas/run.sh /tmp/subkit-task-rework rework withdraw` on managed Cloud Linux. The default four-case suite is preserved. **Needs more work** is a task result decision by a separate human reviewer. The offline provider exposes the original and revised markers, and the harness checks one persisted run, the advanced revision, both messages, the fresh reviewer UI and the reviewer-linked audit. Withdrawal uses normal Cockpit Delete and verifies archived state, stopped run and readable history independently. Neither goal binds an outbound workflow. The launcher records release verification and its own cleanup.

### Completed task to workflow request

With the signed release already resolved in `QA_RELEASE` and Playwright installed,
run the targeted Linux case using an empty output directory:

```sh
bash qa/task-personas/run.sh /path/to/empty-output continue-workflow
```

The case uses two distinct tasks, commits both results through ordinary review,
and verifies the editable Chat handoff and unchanged source receipts. It is
separate from the default recurring cases.
