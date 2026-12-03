# Twilio-compatible operator workflows

Run on managed Linux with Docker Compose, Chromium and the QA Playwright dependency.

```bash
bash qa/twilio/run.sh /absolute/path/to/empty-output-directory
```

The signed release resolver supplies the exact Engine, CLI and Compose. The replica is a loopback-only Twilio-compatible receiver with private synthetic Basic authentication, reserved North American example numbers and a deterministic message ledger. No real Twilio URLs, accounts or messages are used.

- Support uses the shipped list-messages, list-calls and get-message recipes. A bound variant attaches the connector and pins the known synthetic resource paths where the shipped URL cannot authenticate.
- Finance uses account-balance and independently checks the exact decimal and currency.
- Reminder tests the shipped send-sms, the connector-bound workflow with its original form expression intact, and a separately tracked encoding control when necessary. It checks independent message readback and reopens the run in signed Cockpit. A confirmed failure of the unchanged form still fails the journey even when the encoding control succeeds.

Original definitions and exact configured changes are in `recipes.json`. The receiver records form fields and status but never records authentication values.
