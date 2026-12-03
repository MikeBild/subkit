# Tabular integration analyst regression

Run on managed Cloud Linux with Docker Compose, Node, OpenSSL, Python,
Chromium and the repository Playwright dependency. From the repo root run
`npm ci --prefix qa` and then
`QA_CHROMIUM_EXECUTABLE=/usr/bin/chromium bash qa/exploratory/recipes-tabular/run.sh`.
An existing Playwright installation can be selected with
`QA_PLAYWRIGHT_MODULE` (absolute path to its JavaScript module) and an asset
cache with `QA_RELEASE_CACHE`. The evidence directory is printed at startup.

The runner uses signed v12.1.6 assets and a digest-pinned release image. The
production egress policy stays in effect. The only provider destination in
the test is a disposable Compose fixture. The engine does not use external
provider credentials. New workflows are saved through the public drafts API,
approved through public endpoints with a signed-in synthetic Cockpit user, and
started through `POST /v1/executions`. Per goal, the evidence records the
recipe definition hash where applicable, exact source IDs, request targets and
receiver state before and after. The fixture has no route to actual vendors.

| Goal | Positive acceptance criterion |
| --- | --- |
| Airtable table selection | In `appAnalyst01`, discover `tblCurated` with the Status and Owner fields. |
| Airtable cursor pagination | Read the selected table with the initial request followed by offset `page-2`. Return `recCuratedOne` and `recCuratedTwo` with no writes. |
| Airtable record update | PATCH only `recCuratedOne` in `tblCurated`. Change Status to Done while preserving Owner and adjacent records. |
| Sheets sheet selection | Read metadata for `sheet-analyst-01` and identify Orders alongside Audit. |
| Sheets append | Append `o-02, Done` to `Orders!A:B` using RAW input semantics while preserving existing rows and Audit. |

The three original Airtable request definitions are used without step edits.
The separate fixed-target controls use the documented connector ID and explicit
relative path. Both Sheets cases are manually authored provider-API controls.
The v12.1.6 Sheets recipe index is read directly to check availability. A
denied request is recorded as blocked when the fixture independently shows
no requests and no state changes. These cases make no claim about actual
provider delivery unless the receiver confirms it.

The pagination control repeats the saved-execution API request with the same
idempotency key. The release OpenAPI contract says this returns the first
execution ID and `idempotent_replay: true`. This is a trigger replay check.
It establishes no exactly-once guarantee for request delivery or vendor writes.

[Released Airtable recipe and Sheets template data](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/connectors/templates.json) ·
[Workflow approval guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/first-workflow.en.md) ·
[Released OpenAPI and idempotency contract](https://github.com/MikeBild/subkit/blob/v12.1.6/packages/cli-core/src/engine-api/openapi.json) ·
[Sheets metadata](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/get) ·
[Sheets append](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append)
