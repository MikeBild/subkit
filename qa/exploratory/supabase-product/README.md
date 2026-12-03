# Caller-owned delivery preferences

Replay on managed Linux x86-64 with Docker, Node, Chromium and Playwright from the QA lockfile. Place the published v12.1.6 `engine_linux_x64`, `SHA256SUMS` and `SHA256SUMS.sig` in a staging directory. The launcher verifies the signature and executable before startup.

```sh
npm ci --prefix qa
docker pull postgres:18.6-trixie
docker pull postgrest/postgrest:v13.0.8
docker pull chrislusf/seaweedfs@sha256:bb05d66d2963b1cc48073190781c3dd29e2c4c88a2ae2986bf58e38c86d89c6e
bash qa/exploratory/supabase-product/run.sh /path/to/signed-assets /path/to/empty-evidence
```

The connector is the signed engine's built-in Supabase template with an isolated base URL. The fixture contains a thin Supabase-shaped gateway, a real PostgREST server, a PostgreSQL RPC schema and a local OIDC issuer. The issuer mints ordinary short-lived ES256 customer tokens. Only the engine presents the shared project headers to the gateway. The database uses a dedicated non-bypass-RLS role. SeaweedFS supplies the engine's normal object-store prerequisite.

The owner reviews and publishes product-bound workflows in Cockpit. Two fictional customers use the documented product HTTP interface. The small QA browser page displays the confirmation returned by the API and is identified as a fixture. Direct PostgreSQL queries and gateway receipts independently validate the rows. The launcher removes only its disposable containers, volumes, network and temporary credential files.
