# QA-7 design

Reuse the three exploratory operator-caller-budget journeys (local-midnight,
after-dispatch, utf8-input) and their independent provider, caller budget,
operator HTTP and execution-history observations. Add a Retry-After observation
at the existing after-dispatch quota refusal. Keep all existing assertions.

## Components and edges

A receipt-suite adapter under qa/http-budget launches each journey through the
signed-subject launcher (qa/lib/launcher.sh), with server mode and the job's
PostgreSQL and S3 bindings or isolated Compose services on Docker runners.
The adapter converts observations to spec-results.json, preserves failures,
and uses the launcher's verified teardown. Browser approval uses the existing
synthetic operator session. No product files change.

## Inputs and triggers

qa/runner/adapters/suite.ts executes catalog receipt commands and reads
spec-results.json. qa/runner/adapters/environment.ts supplies the disposable
journeys database without Docker. qa/release-pin.sh reads the runner-selected
qa/coverage/release-pin.json; the launcher verifies signed assets and digests.
Catalog cases and suite membership make each ID selectable with --only.

## Pure decisions and tests

A Marquesas window function accepts a UTC instant and returns ready or blocked
with the next valid window. Test 00:00 inclusive, 09:30 exclusive, year rollover,
and fractional-offset local midnight independently. Its CLI writes blocked
receipts before any launch outside the window. Recheck inside the journey before
the billed call; never change the system clock or relax date inequality.
Receipt tests cover passed, failed, missing observations and log mismatches.
AC-1 uses the window tests plus an in-window live run before acceptance.
AC-2/3 reuse full live provider and public readbacks. AC-4 checks positive integer
Retry-After against the budget reset instant, 429 and rate_limited, and no new
dispatch. AC-5 runs each ID via the public runner and inspects receipts.

## Decisions

The owner selected current main over historical v12.1.6 on December 5, and an
explicit blocked outcome outside 00:00–09:30 UTC on December 12. Acceptance
still requires one real in-window pass. Do not mark an environmental block as
a product failure. Keep generated journey prose in English.
