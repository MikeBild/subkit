# Task and monthly usage replay

Use signed v12.1.6 release metadata in QA_RELEASE, Chromium, QA Playwright and Docker Compose on managed Linux.

```sh
bash qa/exploratory/installed-cockpit-positive/run.sh /absolute/empty/evidence \
  "$PWD/qa/exploratory/usage-task-budget/journey.mjs"
```

The fixture only uses a loopback model. The journey opens real Cockpit task, Usage and Overview surfaces. It compares provider counters with the released task, workflow and monthly HTTP readbacks.
