import { pathToFileURL } from "node:url";
import { connectedUpraft } from "./codex-mcp.mjs";
import { analyze } from "./log-summary.mjs";

export async function containerRuntime({ server, appId, since, until }, connect = connectedUpraft) {
  if (!appId || !/^[a-zA-Z0-9_-]+$/.test(appId)) throw Error("Set QA_UPRAFT_APP_ID to the target app ID");
  if (!Number.isFinite(Date.parse(since)) || !Number.isFinite(Date.parse(until)) ||
      Date.parse(until) <= Date.parse(since)) throw Error("Provide an ordered ISO date range");
  const { call, close } = await connect(server);
  try {
    await call("guidance_get", { uri: "upraft://guidance/index" });
    const operationId = "containers.app_logs.list";
    await call("operations_search", { query: "container logs" });
    await call("operations_describe", { operationId });
    const data = await call("operations_call", {
      operationId,
      pathParams: { appId },
      query: { since, until, limit: 100, maxMessageChars: 1600 },
    });
    if (!Array.isArray(data.logs)) throw Error("Upraft returned no logs field");
    return {
      ...analyze(data.logs.flatMap(row => typeof row?.message === "string" ? [row.message] : []),
                 "Upraft MCP SubKit container"),
      since, until, appId,
      hasMore: data.summary?.hasMore,
      deploymentIds: [...new Set(data.logs.map(row => row?.deploymentId)
        .filter(id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id)))],
      scope: "remote deployment context only",
    };
  } finally {
    close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [since, until] = process.argv.slice(2);
  try {
    const summary = await containerRuntime({
      server: process.env.QA_UPRAFT_MCP_SERVER, appId: process.env.QA_UPRAFT_APP_ID, since, until,
    });
    console.log(JSON.stringify(summary));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
