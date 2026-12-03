# S3 reporting and retention replay

Run from the QA root on managed Cloud Linux with Docker Compose, system Chromium, Node, Python, jq, curl with SigV4, OpenSSL, unzip and the QA Playwright dependency.

```sh
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/recipes-s3/run.sh .runtime/recipes-s3
```

The wrapper starts the already qualified RustFS 1.0.6 binary from a checksum-pinned archive on an ephemeral loopback port. The signed SubKit runner starts its own separate engine storage. The business bucket uses the released S3 driver, path-style endpoint and ephemeral AWS SigV4 credentials. No live AWS service is involved.

The catalog readback retains all four signed recipe definitions. Stock copies retain their placeholder connector. Bound copies change only the connector ID. When a write requires standing approval, a separately labeled control adds the released S3 folder and byte limits, plus one permitted delete in the retention case. The service configuration and workflow approval are ordinary released operations. An independent curl SigV4 client seeds the business data and reads actual bucket listings and object bytes after the runs.

[Signed catalog](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/connectors/templates.json) · [RustFS provenance and fixture](../../desktop/oidc-object-store/)
