import { test } from "node:test";
import assert from "node:assert/strict";
import { containerRuntime } from "./upraft.mjs";

const options = {
  server: "upraft", appId: "capp_synthetic",
  since: "2026-11-23T16:00:00Z", until: "2026-11-23T16:10:00Z",
};

test("Upraft discovers and reads the bounded deployment logs, retaining no raw messages", async () => {
  const calls = [];
  let closed = false;
  const summary = await containerRuntime(options, async server => {
    assert.equal(server, options.server);
    return {
      close: () => { closed = true; },
      call: async (tool, args) => {
        calls.push([tool, args]);
        if (tool === "operations_call") return {
          logs: [{message: '{"event":"engine.start","level":"warn","message":"private text"}',deploymentId:"dep_synthetic"}],
          summary: {hasMore: true},
        };
      },
    };
  });
  assert.deepEqual(calls.map(([tool]) => tool), ["guidance_get","operations_search","operations_describe","operations_call"]);
  assert.deepEqual(calls.at(-1)[1], {
    operationId: "containers.app_logs.list", pathParams: {appId: options.appId},
    query: {since:options.since,until:options.until,limit:100,maxMessageChars:1600},
  });
  assert.deepEqual(summary.deploymentIds, ["dep_synthetic"]);
  assert.equal(summary.hasMore, true);
  assert.equal(summary.warnings, 1);
  assert.equal(summary.scope, "remote deployment context only");
  assert.doesNotMatch(JSON.stringify(summary), /private text/);
  assert.equal(closed, true);
});

test("Upraft failure closes the connected transport and is not an empty result", async () => {
  let closed = false;
  await assert.rejects(containerRuntime(options, async () => ({
    close: () => { closed = true; },
    call: async () => { throw Error("MCP unavailable"); },
  })), /MCP unavailable/);
  assert.equal(closed, true);
});
