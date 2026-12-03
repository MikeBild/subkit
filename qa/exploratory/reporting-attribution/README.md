# Reporting attribution replay

Use the managed Linux signed-release launcher with Chromium and QA Playwright installed. Supply resolved v12.1.6 release metadata in QA_RELEASE.

```sh
bash qa/exploratory/installed-cockpit-positive/run.sh /absolute/empty/evidence \
  "$PWD/qa/exploratory/reporting-attribution/journey.mjs"
```

The launcher verifies the signed Engine, CLI and Compose assets. The harness runs three actual approved synthetic transforms across two workflows, deliberately failing one. The execution groups and Cockpit period controls are checked against independently read execution rows and the failed step. Two synthetic conversations send real turns to the isolated OpenAI-compatible model fixture. Independent provider metering and conversation readback are compared to the conversation groups. The generated report includes screenshots and Compose teardown.
