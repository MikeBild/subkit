# Linear planning and issue transition replay

From QA main on managed Linux x86_64, run `qa/exploratory/recipes-linear/run.sh`. Provide Chromium, Docker Compose, Node, npm, Python, GitHub CLI, Playwright, and release registry access. Install Playwright with `npm ci --prefix qa` or set `QA_PLAYWRIGHT_MODULE`. The launcher verifies signed SubKit v12.1.6 and the pinned GraphQL dependency, starts the unique loopback-only project, and records scoped teardown.

The stock definitions come from the live released catalog. Controls carry separate labels and hashes. The fixture runs real GraphQL parsing, type validation and execution using the exercised subset of the pinned public Linear schema. It records each HTTP request and response and saves issue mutations atomically to a disposable file. Fresh independent GraphQL queries reread that file.

`update-issue` takes its changes as input, so the review offers no standing grant (`dynamic_request`). The journey therefore activates the workflow, runs it in a chat and chooses **Allow once** for each state change. Nothing may reach the provider before that decision. A local model on the Docker bridge address only requests the workflow tool. A wrong result after the decision is `failed`; an early stop is `not-met` with its step and error and stays inconclusive.

OAuth, production Linear behavior, webhooks and concurrency are outside this run.

The pack writes results, Cockpit captures, and allowlisted engine events to the printed evidence directory. Report confirmed discrepancies through the canonical [QA issue publisher](../../cloud/README.md#confirmed-product-issue-bridge).
