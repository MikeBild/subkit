# MCP operator cohort replay

Run from managed Linux with Docker Compose and the QA Playwright dependency. Supply v12.1.6 metadata in QA_RELEASE from the release resolver.

```sh
bash qa/exploratory/installed-cockpit-positive/run.sh /absolute/empty/evidence \
  "$PWD/qa/exploratory/mcp-operator-cohort/journey.mjs"
```

The shared launcher verifies release signatures and the Engine, CLI and Compose checksums. The client speaks MCP Streamable HTTP to the actual signed Engine's /mcp endpoint. It negotiates two separate sessions, records shipped tool input schemas, and invokes tools under normal Read and Administration access. Both write calls require browser approval with Allow once. No credentials or session tokens are written to the report. Independent evidence comes from released HTTP reads and Cockpit. All fixtures are synthetic and tenant-local.
