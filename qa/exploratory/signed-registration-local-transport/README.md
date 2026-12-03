# Signed registration with private letter capture

From the private QA repository root on managed Linux:

```sh
bash qa/exploratory/signed-registration-local-transport/run.sh
```

Requires Docker Compose, Node.js, jq, Chromium, and release resolver access. The runner verifies the v12.1.6 release and starts a unique disposable project. Use `QA_HOST_PORT`, `QA_DB_PORT`, `QA_OUTPUT_ROOT`, or `CHROMIUM_BIN` to select available resources.

The signed Standard Webhooks binding, operator browser, execution-authority grant, workflow and execution reads all use the released product. The product's ordinary permissive egress setting applies only in this disposable project so its HTTP connector can reach the private capture service. The engine and capture service sit on an internal-only Docker network. The browser gateway listens on host loopback and forwards only to the engine, with no outward forwarding from the engine. Neither transport nor DNS substitutes for Gmail.

The receiver appends every accepted letter, with no deduplication or SMTP relay. The fixture checks two separately owned synthetic recipient addresses and a fixed sender, subject and body. The signed form backend uses the same ID and exact signed JSON for the replay. Its ephemeral secret and signature stay in memory. The local HTTP delivery result is separate from the blocked official Gmail profile.

The run writes a structured receipt, filtered engine events and a cleanup receipt beneath the printed evidence directory.
