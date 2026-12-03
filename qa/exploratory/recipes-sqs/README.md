# Signed SQS operational cohort

Run on managed Linux with Docker Compose, Node, Chromium and Playwright from the QA lockfile. Resolve the published v12.1.6 release through `qa/release.py` and set `QA_RELEASE` to the resolved metadata JSON. The shared signed-Cockpit launcher verifies the Engine, CLI and Compose bytes.

```sh
npm ci --prefix qa
docker pull softwaremill/elasticmq-native:1.6.14
bash qa/exploratory/recipes-sqs/run.sh /path/to/empty-evidence
```

For this pinned cohort, the served definitions of `aws-sqs/send-message`, `receive-messages` and `delete-message` must equal the tagged workflow and version in [stock-v12.1.6.json](stock-v12.1.6.json). A workspace administrator attaches synthetic SigV4 credentials in Test. A separate member opens the workflow through Cockpit Chat and selects **Run once**. A deterministic local model only selects the named workflow with the fixture arguments. Fresh run pages and execution step responses supply the product readback.

The fixture runs real ElasticMQ state and timers. A loopback observer records request and response fields, hashes receipt handles, and forwards the initial protocol payload to ElasticMQ. The credentialed queue endpoint requires connector-shaped SigV4 headers. An independently signed curl call verifies the fixture accepts those headers. This is a diagnostic check for expected headers and scope, not a cryptographic or AWS IAM validation. The separate permissive endpoint isolates queue semantics, and direct native requests independently verify queue attributes, timestamps and affected message IDs. No live AWS endpoint or credential is used.

The one-submit dispatch checks an empty target and neighboring queue before and after. The claim journey checks an independent empty poll during the 15-second visibility window and redelivery under a new receipt handle after expiry. The completion journey uses that new handle and checks after expiry that only a separately seeded pending job is received. These observations are distinct from successful signed connector dispatch. The launcher writes cleanup receipts for both the local queue and the signed stack.
