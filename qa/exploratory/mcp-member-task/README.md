# Member task from MCP to Cockpit

Use managed Cloud Linux with Docker Compose, Chromium, OpenSSL, jq and the repository's Playwright dependency installed with `npm ci --prefix qa`.

```sh
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/installed-cockpit-positive/run.sh .runtime/mcp-member-task \
  "$PWD/qa/exploratory/mcp-member-task/journey.mjs"
```

A synthetic workspace member uses separate browser, MCP Authoring and MCP Read credentials. The actual released HTTP endpoint handles MCP initialization, listing and calls. The inventory fixture uses two similarly named tasks with identical criteria. The provider is the existing deterministic compatible AI fixture, with a scenario that asks which of two synthetic workbooks should receive the calculated total. The regression measures the selected workbook and amount in the stored result. The fixture creates no actual workbook.

- Authoring saves the tasks with no runs. Independent checks use the Engine task-run list.
- Read finds both tasks by name, selects the intended ID and starts one run. Run state and the sibling history provide distinct readbacks.
- The member opens the returned Cockpit path, answers the business question, verifies the resulting text and confirms it in the browser. MCP reads the final state and independent HTTP reads the conversation and both run histories.

Existing task confirmation and abort coverage exercises tasks from Cockpit. This test covers the MCP Read-to-Cockpit handoff. It omits abort variants.

[Released guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/mcp-clients.en.md#tasks-from-an-ai-client)
