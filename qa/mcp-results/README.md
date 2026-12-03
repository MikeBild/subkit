# Signed MCP result and receipt review

Run in managed Linux with the existing checksum-verifying launcher and Playwright installed:

```sh
QA_FIRST_PARTY_DIAGNOSTICS=1 QA_RELEASE_TAG=v12.1.6 \
  bash qa/task-budget/run.sh /path/to/empty-report mcp-results
```

Three synthetic accounts keep workflow preparation, shipment review and receipt review separate. Workflow versions are activated in the administrator's Cockpit browser session. The other accounts use authenticated HTTP starts and the released Streamable HTTP MCP protocol. The independent loopback provider supplies the shipment dataset and two similarly named CSVs and records byte digests. The harness rereads run/step identity and produced-file links and bytes via released HTTP and reopens runs in Cockpit. The large result is navigated via the raw result's documented path, offset and limit. The fixture does not serve any live request.

See the [tagged MCP tool catalog](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/knowledge/seeds/mcp-tool-catalog.md).
