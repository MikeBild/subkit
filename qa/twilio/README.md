# Twilio-compatible operator workflows

Run on managed Linux with Docker Compose, Chromium and the QA Playwright dependency.

```bash
bash qa/twilio/run.sh /absolute/path/to/empty-output-directory
```

The signed release resolver supplies the exact Engine, CLI and Compose. The replica is a loopback-only Twilio-compatible receiver with private synthetic Basic authentication, reserved North American example numbers and a deterministic message ledger. No real Twilio URLs, accounts or messages are used.

- Support uses the shipped list-messages, list-calls and get-message recipes. A bound variant attaches the connector and pins the known synthetic resource paths where the shipped URL cannot authenticate.
- Finance uses account-balance and independently checks the exact decimal and currency.
- Reminder runs the shipped send-sms, which must be held without a provider call, then the connector-bound workflow with its original form step intact. The receiver must get exactly one request with the exact From, To and Body. The journey checks independent message readback and reopens the run in signed Cockpit.
- The review dialog on the workflow page opens in Production, so it blocks a connector that exists in development only. The journey records that dialog, then grants the development review through the same signed-in reviewer's Cockpit session. If the dialog offers the grant itself, the journey uses it. `approvals` in `observations.json` names the surface.

Original definitions and exact configured changes are in `recipes.json`. The receiver records form fields and status but never records authentication values.
