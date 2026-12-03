# Published Markdown run results

Use a fresh managed Linux release fixture and short-lived bootstrap key. Resolve v12.1.6 with `qa/release.py resolve-tag`, use the verified Compose asset and resolved image digest, and bind the Engine and database to disposable loopback ports. Install Playwright from the QA lockfile with `npm ci --prefix qa`. Then run:

```sh
QA_BASE="$QA_BASE" QA_RUNTIME="$QA_RUNTIME" SUBKIT_BOOTSTRAP_KEY="$SUBKIT_BOOTSTRAP_KEY" \
  node qa/exploratory/published-run-results/journey.mjs
```

The registered Cloud entry point is:

```sh
bun qa/runner/cli.ts run --target main --suites published-run-results
```

Set `QA_PLAYWRIGHT_MODULE` to an absolute module entry path when the managed browser module is installed outside the QA checkout. Otherwise the launcher resolves Playwright from the QA lockfile installation.

The runner creates and activates three saved workflows with exact version checks in an authenticated author session. It reads completed runs through a separately credentialed member and reopens each in a fresh Cockpit session. It saves the exact synthetic Markdown, byte counts and captures under `QA_RUNTIME/evidence`. A nonzero exit indicates a failed or incomplete goal. Remove only the disposable Compose project, synthetic data and local fixture secrets afterward.

The signed v12.1.6 tag does not document changed-record links. This fixture exercises only the released Markdown contract. It makes no provider requests.
