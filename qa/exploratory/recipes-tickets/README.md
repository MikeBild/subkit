# SubKit v12.1.6 recipe QA for GitHub and Jira

Run on managed Cloud Linux x86-64 from this repository root. Install the shared Playwright dependency and Chromium, then run the shard.

```sh
(cd qa && npm ci && npx playwright install chromium)
bash qa/exploratory/recipes-tickets/run.sh
```

Set `QA_CASE` to a recipe slug to reproduce a single case. The runner prints the evidence directory and removes only its uniquely named Compose project. It verifies the release checksums and the running engine image and configuration identity. All provider calls target one disposable fixture service on the Compose network. The host-side test reads fixture state over loopback. No provider credentials are used. The synthetic SubKit admin authenticates through public Cockpit sign-in for workflow approval.

The regression counts the released connector recipe catalog over HTTP, then retrieves the selected executable definitions through the public connector recipe endpoint. Installation is a save through the public workflow draft API. A browser session applies the draft or grants the write authority, and the public execution API starts the saved workflow. This exercises the catalog, draft, approval, and run contracts. It does not exercise the Cockpit recipe picker or AI authoring.

Each case states its business expectation before the run. The fixture independently records calls and state, including request method, path, query, synthetic payload, header presence with values redacted, and response status. The report also records the released recipe hash, execution result and observed transform output where available. Any selected-recipient binding or edited transform is identified as a separate variant of the published goal.

[Released connector catalog source](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/connectors/templates.json) · [First workflow and review guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/first-workflow.en.md) · [Released public OpenAPI](https://github.com/MikeBild/subkit/blob/v12.1.6/packages/cli-core/src/engine-api/openapi.json)
