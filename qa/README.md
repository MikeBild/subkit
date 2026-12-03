# End-user journeys

Every journey is one user goal on a shipped surface of SubKit: Desktop, CLI, Web Clipper, MCP, HTTP or Cockpit. The specs live in [`journeys/`](journeys/README.md), the harnesses next to them under `qa/`, the runner in [`runner/`](runner/README.md).

```mermaid
flowchart LR
  D["SubKit Cloud<br/>daily + release.published"] -->|workflow_dispatch| W["journeys.yml"]
  W --> R["qa/runner"]
  R -->|suites| S["SubKit under test<br/>main build or signed release"]
  R -->|receipts| F["SoFaKit verification"]
  R -->|found-by-qa issue + evidence| I["GitHub issue"]
  I -->|critical, major| B["SoFaKit backlog fixer"]
  B -->|merge closes issue| W
```

## Reproduce a journey

```bash
bun qa/runner/cli.ts run --target main --only <journey-id>
bun qa/runner/cli.ts run --target v14.5.0 --suites <suite>
```

Linux suites need Linux with Docker, Desktop suites need macOS on Apple silicon. Without `SOFAKIT_URL` and `QA_PUBLISH=1` a run only prints its report.

## Add or change a journey

1. Edit `journeys/catalog.json`.
2. Run `bun qa/runner/cli.ts specs` to regenerate `journeys/**/*.md`.
3. Keep `bun test qa/runner` and `bun qa/runner/cli.ts specs --check` green.

A journey that exposes a product defect stays as `known-failing` with the defect in `reason`.
