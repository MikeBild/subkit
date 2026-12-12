# Sources first-navigation comparison (#1339)

The ordinary `cockpit-source-view-query-link-opens-filtered-inventory-after-reload`
case retains its setup, original-context reload, and fresh-context observation.
The historical receipt from GitHub run 48746224492 remains evidence of ten initial
script 429s and recovery only after reload. It was a GitHub candidate build, not a
published signed release.

Select **only** `cockpit-source-view-query-isolated-first-navigation` in the existing
`journeys` workflow, on the ref under test, with `mode=run`,
`target=main`, and `trigger=manual`. Here `main` builds the checked-out workflow
revision; the release metadata and `qa-commit.txt` identify the actual commit.
The diagnostic has its own suite `launcher-cockpit-source-query-isolated`, so an
ordinary suite reservation never includes or invokes it. Do not select both cases
when seeking a single-case receipt.

Equivalent CLI selection:

```sh
bun qa/runner/cli.ts run --target main --only cockpit-source-view-query-isolated-first-navigation
```

The replacement diagnostic uses the product tree from #1323 at
`3c0acfac652bfd13f454962729fcc0aeb05c0b2c`.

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
Chromium main-frame document commits are counted through screenshot completion.
A second document fails the diagnostic, including a reload of the same URL.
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
The regular Sources evidence on the #1323 tree is in GitHub run 48944282239.
Record the separate isolated result against the tested diagnostic commit.
Shared startup product work belongs to #1330 and group-link reload to #1340.
