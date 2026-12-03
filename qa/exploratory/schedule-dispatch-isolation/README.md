# Signed workflow schedule dispatch isolation

This managed Linux replay uses the released Engine binary, Cockpit and a disposable PostgreSQL database. It uses normal workflow and schedule operations, a released HTTP schedule edit, and a Cockpit browser-session grant. No external workload, clock override, database write, manual trigger or hosted job is needed.

```sh
export QA_RELEASE_TAG=v12.1.6
resolver=$(mktemp -d)
GITHUB_OUTPUT="$resolver/output" QA_RUNTIME="$resolver" python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
export QA_RELEASE="$(sed -n 's/^release=//p' "$resolver/output")"
bash qa/exploratory/installed-cockpit-positive/run.sh /path/to/empty-output \
  "$PWD/qa/exploratory/schedule-dispatch-isolation/journey.mjs"
```

The edited workflow and its sibling start with the same due minute. Only one is moved two minutes later. The receiver for each dispatch is the persisted workflow execution and its transform output, joined to the exact workflow, schedule and occurrence over the released HTTP API. The sibling reaching its original minute supplies a positive clock/reconciler control for the other workflow's absence.

A separate workflow revision adds a required input after an active schedule was created. The replay verifies the held occurrence without execution or automatic pause, corrects the saved input, and links the resulting run to the same schedule and newly approved version. This is distinct from the already reviewed pause/resume and catch-up journey.

The timing uses real UTC minute boundaries and allows up to 70 seconds past each boundary. Setup or timing failures are kept as inconclusive.
