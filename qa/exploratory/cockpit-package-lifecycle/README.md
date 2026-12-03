# Cockpit package lifecycle

This is a **pending** four-goal normal-user package-surface suite. It does not add a
reviewed-catalog credit until a managed run produces a valid signed-release receipt.

It uses two disposable, loopback-only engines resolved by the existing Cloud runner.
All data is synthetic. The browser completes the documented Cockpit package actions;
independent HTTP reads verify the target state.

| ID | User goal | Independent readback |
| --- | --- | --- |
| `cockpit-package-export-selects-category-and-dependency` | Export a selected workflow category from Cockpit. | Archive bytes and the selected workflow/dependency identities. |
| `cockpit-package-preview-cancel-keeps-target-unchanged` | Review then cancel an import. | Target workflows, connectors and install IDs unchanged. |
| `cockpit-package-apply-shows-install-and-destination-readback` | Apply the reviewed plan and find it in install history. | Target-local workflow/connector IDs and one install record. |
| `cockpit-package-conflict-keeps-local-draft` | Protect a destination edit from a later package import. | Cockpit conflict indication and persisted local draft name. |

The v12.1.6 contract is the published [CLI and Cockpit package guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/use-the-subkit-cli-on-your-machine.en.md#move-a-package-between-engines).
The launcher receives the release resolved by `qa/runner`; it writes
`release-contract.json` from that resolver and rejects a tag mismatch.

Run on a managed Cloud Linux worker (not on a developer machine):

```sh
bun qa/runner/cli.ts run --target main --suites cockpit-package-lifecycle
```

Expected evidence is copied into the run folder as `spec-results.json`,
`release-contract.json`, and four masked Cockpit screenshots. A non-passing goal
exits nonzero and remains pending rather than receiving coverage credit.
