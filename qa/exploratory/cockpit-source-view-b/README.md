# Sources first-navigation comparison (#1339)

The ordinary `cockpit-source-view-query-link-opens-filtered-inventory-after-reload`
case retains its setup, original-context reload, and fresh-context observation.
The historical receipt from GitHub run 48746224492 remains evidence of ten initial
script 429s and recovery only after reload. It was a GitHub candidate build, not a
published signed release.

Select **only** `cockpit-source-view-query-isolated-first-navigation` in the existing
`journeys` workflow, on the pushed `factory/1339` ref, with `mode=run`,
`target=main`, and `trigger=manual`. Here `main` builds the checked-out workflow
revision; the release metadata and `qa-commit.txt` identify the actual commit.
The diagnostic has its own suite `launcher-cockpit-source-query-isolated`, so an
ordinary suite reservation never includes or invokes it. Do not select both cases
when seeking a single-case receipt.

Equivalent CLI selection:

```sh
bun qa/runner/cli.ts run --target main --only cockpit-source-view-query-isolated-first-navigation
```

The authorized baseline is the merge of product candidate
`57ea897bd33f7def7768728e69e0389c8f981cf6` and QA `6be2e5c0a`, whose tree is
`4c0ca71b19693f49730a41b6a7b0483fb9a7a3bc`. New diagnostic changes are confined to QA.

Preparation creates exactly two synthetic documents (one match and one control),
a member credential, and a valid session. It uses Sources to generate the actual
installed query URL. The launcher then stops its Engine PID and starts the same
executable with the same arguments, environment, cwd, origin, database, object
files, encryption key and launch secret. It never resets persistent storage or
changes production limits. The private handoff stays in the disposable runtime,
not the uploaded evidence.

Measurement independently checks the owner session, member identity, source
detail, and inventory after restart. A fresh Chromium context receives only the
session cookie and opens the copied URL as its first browser navigation at 1280px.
It records the document status, unchanged URL, restored query and exact row names.
It does not reload, retry, intercept requests, or warm browser assets.

Inspect `result.json` (including `engine_log_missing`), `engine.jsonl`,
`restart.json`, and `isolated-first-view.jpg`. HTTP records carry preparation or
measurement phase, timestamp, resource type and Retry-After. Chromium wire events
provide the actual HTTP status for Engine correlation (including 304 revalidation);
`browserHttp` separately retains the browser-visible status and request timing.
Engine logs retain both process lifetimes; restart timestamps delimit them.
The screenshot is captured even on timeout or assertion failure. A 200 document
alone cannot pass, and a 429 cannot be converted into a pass by recovery.

The owner dispatches the hosted comparison and reviews its individual receipt.
Local runner tests establish diagnostic behavior, not hosted product acceptance.
Keep #1339's first-navigation product criterion open pending that evidence.
Shared startup product work belongs to #1330 and group-link reload to #1340.
