# QA-1 design

The human answer on issue #1017 makes the nightly resolved signed release authoritative, superseding main and the historical v12.1.6 setup. No product files or spec change.

## Components and triggers

Add the two cases to `qa/desktop/nightly/journeys.py` and the existing desktop-nightly catalog suite. `qa/runner/core/plan.ts` selects release/macOS suites; `qa/runner/adapters/suite.ts` forwards individual IDs to `run.py --only`. Nightly calls the same run.py catalog. Its existing per-journey profile, phase process lifecycle, receipt and cleanup supply isolation. Extend the native driver to observe and change the selected language; phase two reads the selection in another PID and restores the observed original. Invitation uses existing field editing, visible error assertions and independent AX field readback.

The local catalog command will prepare the signed bundle using the existing release verifier before calling run.py; record the exact resolved tag and downloaded DMG digest. Unsupported hosts return 77. Native UI observations require Apple Silicon and Accessibility permission.

## Pure core and edges

`check_malformed_invitation(ctx) -> list[assertion]` checks replacement readback and absence of a server profile. `check_language_persistence(ctx) -> list[assertion]` checks original/target/reopened/restored selections, distinct phase PIDs, with locale snapshots retained only as diagnostics. The runner supplies AX captures and disk snapshots. Only validated language names cross into phase placeholders. The driver uses AX selected/value attributes; missing or ambiguous controls cannot pass.

## Tests

- AC-1: malformed invitation registration and selection; replacement mismatch fails the real readback judge.
- AC-2: phase observations pass only with a changed language, a different PID, matching reopen selection and restored original; stale selection and failed restoration fail. Missing, malformed or contradictory private snapshots cannot override matching Accessibility readbacks.
- AC-3: real catalog selection for each ID on release/macOS; unsupported local host returns 77. Existing runner tests, nightly Python tests and generated spec checks remain green.

Use the nightly driver rather than a second receipt pipeline around the historical standalone scripts. Keep release signature verification and existing guards. No Compose is started by these journeys. Native release execution cannot be claimed from Linux unit tests.
