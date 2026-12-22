# Business data journeys

The QA-owned end-user goals exercise the released JavaScript transform sandbox with synthetic, disposable data. Each creates a draft, approves its exact version in a signed-in Cockpit session, runs the saved workflow, then reads the persisted execution and step output by ID. No network, filesystem, external credential, or production data is used.

The original six regression goals map to the v12.1.6 [Sandbox data tools reference](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/sandbox-data-tools.en.md):

- invoice payment reconciliation — `sk.money`
- quoted multiline partner roster — `sk.csv`
- Berlin DST booking cutoff — `sk.date`
- inventory reconciliation by SKU — `sk.diff.records`
- supplier XML mixed content — `sk.xml`
- localized weekly report — `sk.template`

## Additional business goals

The new cases use the same release, approval path and artifact schema. A short-lived read-only member independently opens the persisted results. The regional handoff uses a second read-only member and a second execution ID for its other recipient. The two regional views are one goal and share one source instant.

| Goal | Independent acceptance |
| --- | --- |
| Line-item VAT posting | Read the synthetic register entry at its saved execution and step IDs. Its three line amounts, declared half-up rounding, net, VAT and gross totals must match the expected decimal strings. The register is the stored workflow output; this suite does not contact an accounting system. |
| Supplier order rejection and recovery | A required quantity missing from the order produces a public failed step with schema error and no published result. A corrected resubmission to the same approved workflow version receives a new execution ID and a recorded acceptance. |
| Spreadsheet report consumer | Read the actual generated CSV as a separate member. Python's independent strict CSV parser verifies caller-selected column order, two rows, embedded quotes and newline, comma and Unicode preservation, and formula neutralization for both cells. No Excel application is run. |
| Duplicate inventory rejection | A duplicate SKU produces a public failed step and no partial result. A corrected distinct-key snapshot publishes the expected reconciliation in a separate execution. The original success-only inventory case remains a regression check. |
| Supplier tracking handoff | Independently parse the persisted URL and compare ordered repeated keys and decoded Unicode values. The reserved fixture destination is not requested. |
| Contract renewal | Reopen the persisted date-only result and verify February 29 and the explicit date type without treating it as a timestamp. |
| HTML notification preview | Read the persisted HTML as a separate member and render it in a fresh Chromium context. Text remains literal and no element from the customer value appears. No message is delivered. |
| Regional handoff | Open two distinct persisted execution outputs through separate read-only members, verify their different local dates and offsets, and independently convert both values back to the identical UTC instant. This differs from the original Berlin DST ambiguity case. |

Run on managed Cloud Linux with Docker Compose, Node, QA Playwright and Chromium:

```sh
bash qa/business-data/run.sh /tmp/subkit-business-data-evidence
```

The runner checks shell, JavaScript and embedded fixture syntax before provisioning. It verifies the release signatures and exact Linux engine digest, then starts an isolated loopback stack with an offline mock provider. Outputs are recorded in `result.json` and `spec-results.json`. `release.json` records immutable release hashes and `teardown.json` records cleanup. Cases run independently and retain the failure stage and any persisted output already available.

## Statement and appointment decisions

Set `QA_BUSINESS_DECISIONS=1` to select only the three decision journeys. This mode requires release metadata in `QA_RELEASE` as supplied by the Cloud runner or obtained using `qa/release.py resolve-tag`. It uses exact Cockpit grants and independent Python Decimal and zoneinfo oracles. It leaves the default suite and its case count intact.

```sh
QA_BUSINESS_DECISIONS=1 bash qa/business-data/run.sh /tmp/subkit-business-decisions
```

## Independent sandbox-data dispatch

Run `bash qa/business-data/run.sh delivery /tmp/subkit-business-delivery` against resolved
release metadata in `QA_RELEASE`. The workflow owner activates each exact version using
the visible Cockpit approval sheet. A public HTTP invocation uses that grant. The harness
reopens the execution in Cockpit, reads the stored result independently, and checks the
exact loopback receiver payloads. A duplicate inventory key must fail before the dispatch
step. The payroll policy selections are two inputs for one workflow-owner goal.

## Nightly single-journey suites

The suites `business-data-appointment-dst-gap`, `business-data-appointment-dst-fold` and
`business-data-berlin-booking-cutoff` run only `appointment-rebook-dst-gap`,
`appointment-select-later-dst-fold` and `berlin-booking-cutoff`, each
through `qa/business-data/decisions.sh <journey-id> <evidence-directory>`:

```sh
bun qa/runner/cli.ts run --target main --only appointment-rebook-dst-gap
```

The wrapper checks Docker with Compose, Chromium and Playwright before provisioning
and writes a blocked receipt with exit 77 when one is missing. It selects the journey
through `QA_BUSINESS_ONLY` (an unknown id is an error), runs `run.sh decisions` (the Berlin
cutoff: `run.sh` in its default baseline mode) in a fresh child directory and copies `spec-results.json`, `result.json`,
`release-verification.json` and `teardown.json` to the evidence directory.
`run.sh` honours the runner's `QA_PROJECT`, `SUBKIT_HOST_PORT` and `SUBKIT_DB_PORT`.
Next to the Python zoneinfo oracle, the independent consumer requires the literal
criterion values: 03:30 Chicago (UTC−05:00), 04:30 New York (UTC−04:00) and one
instant, 08:30 UTC.
For the fold journey it requires the later instance of 01:30 New York on 2026-11-01:
01:30 at UTC−05:00, 06:30 UTC, and 23:30 Phoenix (UTC−07:00) on 31 October.
For the Berlin cutoff the independent consumer (`berlin-cutoff.mjs`) requires the literal
criterion, 2024-10-27T00:30:00Z, in the execution result and the step output, and checks with the
runtime's own Europe/Berlin time-zone data that this instant is 02:30 at UTC+02:00 while one hour
later is 02:30 again, at UTC+01:00: the earlier of the two occurrences.
