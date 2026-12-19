import { expect, test } from "bun:test";
import type { AgentBrowserResult } from "./agent-browser.ts";
import { createClosedStreamClient, STREAM_RECHECK_MS } from "./closed-stream.ts";
import { FOCUSED_FIELD_SCRIPT } from "./field-kind.ts";

const DISABLE = "agent_browser_stream_disable";
const done: AgentBrowserResult = { ok: true, data: null };

function setup(answer: (tool: string) => AgentBrowserResult = () => done) {
  const calls: string[] = [];
  let time = 1_000;
  const client = createClosedStreamClient(
    {
      async call(tool) {
        calls.push(tool);
        return answer(tool);
      },
    },
    () => time,
  );
  const signal = new AbortController().signal;
  return {
    calls,
    client,
    call: (tool: string) => client.call(tool, {}, signal),
    wait: (ms: number) => {
      time += ms;
    },
  };
}

test("the local stream is closed before the browser starts", async () => {
  const { calls, call } = setup();
  await call("agent_browser_open");
  await call("agent_browser_snapshot");
  expect(calls).toEqual([DISABLE, "agent_browser_open", "agent_browser_snapshot"]);
});

test("every input checks again, because a restarted browser opens the stream", async () => {
  const { calls, call } = setup();
  await call("agent_browser_open");
  await call("agent_browser_fill");
  expect(calls).toEqual([DISABLE, "agent_browser_open", DISABLE, "agent_browser_fill"]);
});

test("a close and a pause lead to a new check", async () => {
  const { calls, call, wait } = setup();
  await call("agent_browser_open");
  await call("agent_browser_close");
  await call("agent_browser_open");
  wait(STREAM_RECHECK_MS);
  await call("agent_browser_snapshot");
  expect(calls.filter((tool) => tool === DISABLE)).toHaveLength(3);
});

test("an already closed stream counts as closed", async () => {
  const { calls, call } = setup((tool) =>
    tool === DISABLE
      ? {
          ok: false,
          code: "browser_action",
          error: "Streaming is not enabled for this session",
        }
      : done,
  );
  expect((await call("agent_browser_fill")).ok).toBe(true);
  expect(calls).toEqual([DISABLE, "agent_browser_fill"]);
});

test("nothing is typed while the stream cannot be closed", async () => {
  const { calls, call } = setup(() => ({ ok: false, code: "browser_action", error: "busy" }));
  expect(await call("agent_browser_fill")).toMatchObject({
    ok: false,
    code: "browser_stream_open",
  });
  expect(calls).toEqual([DISABLE]);
});

test("a stopped step stays a stopped step", async () => {
  const { call } = setup(() => ({ ok: false, code: "stopped", error: "Stopped." }));
  expect(await call("agent_browser_open")).toMatchObject({ ok: false, code: "stopped" });
});

test("SubKit does nothing on the page while the person is in control", async () => {
  const { calls, client } = setup((tool) =>
    tool === "agent_browser_stream_status"
      ? { ok: true, data: { enabled: true, port: 4000 } }
      : done,
  );
  const signal = new AbortController().signal;
  expect(await client.stream.open(signal)).toBe(4000);
  expect(await client.call("agent_browser_snapshot", {}, signal)).toMatchObject({
    ok: false,
    code: "person_in_control",
  });
  await client.stream.navigate("agent_browser_back", signal);
  await client.stream.close();
  expect((await client.call("agent_browser_snapshot", {}, signal)).ok).toBe(true);
  expect(calls).toEqual([
    "agent_browser_stream_enable",
    "agent_browser_stream_status",
    "agent_browser_back",
    DISABLE,
    DISABLE,
    "agent_browser_snapshot",
  ]);
});

test("during a takeover only the kind of the field is asked, never a value", async () => {
  const asked: unknown[] = [];
  const field = { secret: true, place: "3", length: 4 };
  const client = createClosedStreamClient(
    {
      async call(tool, args) {
        if (tool === "agent_browser_eval") asked.push(args);
        return { ok: true, data: { result: JSON.stringify(field), port: 4000, enabled: true } };
      },
    },
    () => 0,
  );
  const signal = new AbortController().signal;
  expect(await client.stream.focusedField(signal)).toBeNull();
  await client.stream.open(signal);
  expect(await client.stream.focusedField(signal)).toEqual(field);
  expect(asked).toEqual([{ script: FOCUSED_FIELD_SCRIPT }]);
});

test("a field question that fails gives no kind", async () => {
  const { client } = setup(() => ({ ok: false, code: "browser_action", error: "gone" }));
  const signal = new AbortController().signal;
  await client.stream.open(signal);
  expect(await client.stream.focusedField(signal)).toBeNull();
});
