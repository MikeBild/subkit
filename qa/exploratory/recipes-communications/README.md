# Released communication recipes

The harness targets a disposable Cloud Linux Docker project. It resolves and verifies SubKit v12.1.6, checks the running image config, compares the signed release's source roster with the live catalog, and runs independently asserted provider goals. Use an installed Playwright Node module and Chromium.

```sh
export QA_RUN_PARENT=/path/to/scratch
export QA_PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs
export QA_CHROMIUM=/usr/bin/chromium
bash qa/exploratory/recipes-communications/run.sh
```

Pass `room`, `revise`, `react`, `email`, `analytics` `chat`, `email-templates`, or `email-template-send` to select cases. The default loopback engine, database and fixture ports are 39073, 35473 and 39074. Override them with `SUBKIT_HOST_PORT`, `SUBKIT_DB_PORT` and `QA_FIXTURE_PORT` for another isolated run. The launcher writes evidence under a new scratch directory and removes only its Compose project and credentials on exit.

All operational connectors resolve to one fixture on the project's private network. The engine uses an isolated permissive egress setting to reach those private URLs. The fixture models selected routes and resulting state. It does not authenticate against real providers or send real messages. Headers are recorded only as redacted presence, plus a JSON content-type check. Addresses use the reserved `.invalid` domain and provider record IDs are synthetic.

Slack and SendGrid start from the workflow returned by each published recipe-detail API. The harness persists a normal draft with an explicit synthetic connector ID and bounded calls instead of the connector URL placeholder. It preserves the recipe request bodies, paths and step ordering. It grants a one-run authority through the supported HTTP endpoint using a signed-in synthetic Cockpit session, then invokes the saved workflow through the normal execution API.

The Analytics case first uses the signed CLI's public `workflows create --from-recipe daily-analytics-report` install path with GA4 and Gmail fixture bindings. It records the original workflow's authority rejection and the unchanged receiver baseline. To exercise actual mail delivery, it uses a separate configured draft with the fixture property set explicitly in both GA4 paths and bounded requests. It observes one real scheduler occurrence using an accelerated minute cadence, then removes the test schedule. The recipe's 07:00 Europe/Berlin calendar time is recorded as metadata. The fixture validates two GA4 query bodies, Gmail MIME headers and decoded HTML, the final transform and the mailbox record.

Google Chat has a released connector template and setup guidance but no executable per-template recipe or Solutions entry in this release. The supplemental case configures the template against the fixture and manually authors the relevant documented REST operations. It lists spaces and posts to one explicit existing thread using `REPLY_MESSAGE_OR_FAIL`. It proves local routing and thread preservation only. Google Cloud app creation, OAuth setup, Workspace publication and real delivery are outside the fixture. The case does not count as a published recipe goal. [List spaces](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces/list) · [Create a message](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces.messages/create)

The two email template cases use the released SendGrid recipes. One locates the registration confirmation among two dynamic templates and checks the saved workflow step result. The other passes the chosen template ID and explicit merge fields, then checks the exact request and the independent fixture mailbox. Run both with `bash qa/exploratory/recipes-communications/run.sh email-templates email-template-send`. The fixture models provider acceptance and rendering locally. This does not exercise Gmail's signed reply profile.
