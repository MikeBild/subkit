# Intake decision tranche

The reconciled roadmap contains six distinct recurring cases and five overlapping controls. Its withdrawn Member-refusal expectation is invalid because the released Member role has the required confirmation permissions.

Run the six recurring cases on managed Linux with the signed release, Docker Compose, Playwright and Chromium.

```bash
bun qa/runner/cli.ts run --target main --suites intake-decision-tranche
```

The standalone command below also runs the five overlap controls. For a focused standalone replay, pass a comma-separated `QA_INTAKE_CASES` list of live IDs. The replacement briefing control requires the replacement case in the same stack.

```bash
bash qa/task-budget/run.sh /path/to/empty-output-directory intake-tranche
```

The original execution, including the invalid expectation, is retained at [QA commit c3a25e97](https://github.com/MikeBild/subkit-qa/tree/c3a25e97de8bae32bfeb9b5f7f7fdb6f4f93636f/reports/runs/cloud-intake-decision-tranche-v12.1.6-20261123). Use that commit to replay the historical harness. Live enumeration follows the reconciled roadmap and rejects the withdrawn ID.
