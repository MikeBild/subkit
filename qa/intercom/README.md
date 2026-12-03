# Intercom support and nurture QA

Run on managed Linux from private QA main with Docker Compose, Node, Playwright and Chromium available.

```bash
bash qa/intercom/run.sh /absolute/path/to/empty-output-directory
```

Use `QA_PLAYWRIGHT_MODULE` for an existing Playwright installation and `QA_CHROMIUM_EXECUTABLE` to choose the Chromium executable. The replay resolves v12.1.6, verifies both release manifest signatures and the Linux Engine, CLI and Compose digests, then creates its own workspace and Compose project. Provider reads and writes go to an authenticated loopback simulator. The replay uses the disposable self-hosted Engine's documented egress setting and the workspace is destroyed on exit. The browser is restricted to the local Cockpit origin.

- A support member uses released contact and conversation recipes to resolve two same-name contacts. An owner reviews the saved drafts in Cockpit. The suite checks one authorized comment on the selected conversation, the provider admin identity and body, then verifies the other thread independently.
- A different growth member manually invokes the same saved nurture workflow twice for the same two synthetic trial contacts. The recipe's schedule metadata is preserved. Both runs are manual. The receiver sends a distinct Date header per return, and the harness reads only the exact encrypted state row for the fixture workflow using the disposable key. It never modifies the database. It compares the released recipe, a connector-bound variant and a separately identified response-shape control. The replay keeps the provider receipt, CLI results, Cockpit approvals and independent Engine execution readback distinct.

The simulator checks the request shapes needed for this replay. Real Intercom consent, account policies, network behavior, scheduling and external delivery are outside the measured scope.
