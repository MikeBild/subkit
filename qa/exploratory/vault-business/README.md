# Vault business bindings

Run on managed Linux with Docker Compose, Chromium, Playwright and standard signed release resolution metadata in `QA_RELEASE`.

```bash
bash qa/exploratory/vault-business/run.sh /absolute/path/to/empty-output-directory
```

The signed CLI creates synthetic Vault entries from stdin using ordinary person or workspace scope. Two member accounts each run the same approved renewal workflow. A separate approved dispatch workflow runs in Test and Production with the same workspace handle and an environment-specific Vault item. The browser session submits the approved authority through the released Cockpit API. The loopback receiver uses dummy credentials to choose a synthetic ledger, never logs the values, and independently records the business output. Expected results are specified separately from the receiver's raw records and calculations.
