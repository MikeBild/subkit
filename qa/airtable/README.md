# Airtable inventory journeys

Run on managed Linux x86-64 with Chromium, Docker Compose and Node.

```sh
npm ci --prefix qa
bash qa/airtable/run.sh /path/to/empty-output-directory
```

The replay uses the signed v12.1.6 Engine, Cockpit and CLI. The Airtable connector is bound to an authenticated loopback receiver from creation. The disposable self-hosted Engine uses the documented permissive egress setting to reach that receiver. The browser only accesses Cockpit on loopback. No live Airtable account or service is needed.

The receiver implements the tested Airtable Web API v0 subset, including metadata names and IDs, bearer authentication, single-record create, partial update and deletion, and URL-encoded formula and opaque offset parameters. It keeps 101 reorder matches so the normal 100-item page size invokes a second request. It accepts one fixture formula and does not aim to implement Airtable's formula language.

The member saves stock recipe steps first and an independent owner reviews them in Cockpit. The runner preserves stock outcomes separately. When the stock step cannot call the provider, the corresponding control binds the connector explicitly, declares bounded request variables and call limits, and pins each write to the selected base and table. It also pins the delete record ID and marks deletion as destructive. Read workflows run from the released CLI. Writes use the normal execution endpoint with their real Cockpit authority. A separate authenticated HTTP client reads the provider state.

The review dialog on the workflow page opens in Production, so it blocks a connector that exists in development only. The journey records that dialog, then grants the development review through the same signed-in reviewer's Cockpit session. If the dialog offers the grant itself, the journey uses it. `approvals` in `observations.json` names the surface.

The unchanged create, update and delete recipes declare no write boundary, so their first run is held. Afterwards the owner runs each of them from a chat with a scripted model, selects **Allow once** and the journey reads the provider record independently. Only these live runs can settle the unchanged-recipe case; a held run never counts as a pass.

## Changed-record release boundary

Set `QA_AIRTABLE_SCENARIO=changed-record-boundary` with the same signed release metadata and launcher. The owner reviews two drafts derived from the built-in update recipe and selects **Apply only** or **Approve with write access**. A member runs each saved workflow and opens its result in a freshly signed-in Chromium context. HTTP, released Linux CLI and MCP compare the exact run IDs and business outcomes. The loopback receiver verifies the three writes in order, two same-label records, and zero writes on hold. Browser routing rejects non-loopback requests, including new tabs in the same context.

The v12.1.6 contract does not expose changed-record links. This mode records the shipped controls and Cockpit graph state separately from the unavailable link journey. It adds no recurring case or coverage credit.
