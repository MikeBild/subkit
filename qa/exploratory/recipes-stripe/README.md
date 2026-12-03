# Stripe customer and billing replay

From the QA repo root on Cloud Linux x86_64, run `qa/exploratory/recipes-stripe/run.sh` with Chromium, Docker Compose, Node, Python and a GitHub connection for release resolution. Install Playwright with `npm ci --prefix qa`, or provide `QA_PLAYWRIGHT_MODULE` and optionally `CHROMIUM_BIN`.

The launcher verifies signed v12.1.6 and creates a new disposable Compose project. Stripe requests target only the local fixture. The recorded endpoints implement the relevant Stripe-compatible form, idempotency, list envelope and cursor semantics against synthetic state. No credentials, real accounts or money are used. The suite runs each stock definition as served, adding a unique workflow slug, before separately labeled edits. The receiver journal and independent readbacks are written to the evidence directory. Zero residual Compose resources are checked at teardown. A nonzero run exit means a checked business outcome was unmet or setup was interrupted.

The provider supports newest-first cursor pagination and rejects an explicitly empty starting cursor. The incremental replay uses explicit saved-workflow invocations and does not wait for a daily schedule. A bounded edited control compares timestamps locally over one provider page, so it cannot certify ordering across multiple pages or timestamp ties.
