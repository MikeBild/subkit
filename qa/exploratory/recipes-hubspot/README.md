# HubSpot commerce and support replay

Run from the QA repository root on Linux x86_64 with Docker Compose, Chromium, GitHub CLI, Node and Python. Install Playwright with `npm ci --prefix qa` or set `QA_PLAYWRIGHT_MODULE` to a compatible module entry. Set `CHROMIUM_BIN` if Chromium is outside its default path.

```sh
qa/exploratory/recipes-hubspot/run.sh
```

The launcher verifies and uses signed v12.1.6, starts a unique loopback Compose stack, and removes its containers, network and volumes afterward. The connector points only to the disposable HTTP fixture with no provider credentials. The fixture implements the exercised CRM response envelopes, property projection, cursor pagination and independent state readback. Authentication, eventual search indexing and HubSpot account-specific stages are outside the fixture.

The replay captures the served recipe JSON, declared expectations, the submitted definition hash, approval and execution receipts, and the fixture's independent journal. Edited definitions have distinct labels. A nonzero exit means at least one business outcome was unmet or setup was interrupted.

Set `QA_GOAL` to a case ID from the replay to repeat one case in a fresh workspace. For confirmed findings, retain the per-kind attachment availability and public SHA-256 receipts, then use the canonical [QA issue publisher](../../cloud/README.md#confirmed-product-issue-bridge) by way of `qa/cloud/issues.py --report ... --dry-run` and `--publish`. For existing issue backfills, render the canonical attachments, verify each public asset by kind and digest and use `--check-public` before editing the existing issue.
