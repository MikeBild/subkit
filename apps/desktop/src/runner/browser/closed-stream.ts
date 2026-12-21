import { z } from "zod";
import { textOf } from "../../shared/local/browser-rules.ts";
import type { AgentBrowserClient, AgentBrowserResult } from "./agent-browser.ts";
import { FOCUSED_FIELD_SCRIPT, focusedField } from "./field-kind.ts";
import type { StreamAccess } from "./takeover.ts";

export const STREAM_RECHECK_MS = 60_000;
const STREAM_CLOSE_MS = 10_000;
const FOCUSED_FIELD_MS = 3_000;

const INPUT_TOOLS: ReadonlySet<string> = new Set([
  "agent_browser_fill",
  "agent_browser_type",
  "agent_browser_select",
  "agent_browser_press",
]);

const STREAM_OPEN: AgentBrowserResult = {
  ok: false,
  code: "browser_stream_open",
  error: "The browser tool could not be closed to other programs.",
};

const IN_CONTROL: AgentBrowserResult = {
  ok: false,
  code: "person_in_control",
  error: "The person is using the browser right now.",
};

const StreamStatusSchema = z.object({
  enabled: z.literal(true),
  port: z.number().int().min(1).max(65_535),
});

export interface ClosedStreamClient extends AgentBrowserClient {
  readonly stream: StreamAccess;
}

function closedAnswer(result: AgentBrowserResult): boolean {
  return result.ok || /streaming is not enabled/iu.test(result.error);
}

export function createClosedStreamClient(
  client: AgentBrowserClient,
  now: () => number,
): ClosedStreamClient {
  let held = false;
  let checkedAt: number | null = null;
  const disable = (signal: AbortSignal) => client.call("agent_browser_stream_disable", {}, signal);
  return {
    stream: {
      async open(signal) {
        held = true;
        checkedAt = null;
        await client.call("agent_browser_stream_enable", {}, signal);
        const status = await client.call("agent_browser_stream_status", {}, signal);
        const parsed = StreamStatusSchema.safeParse(status.ok ? status.data : null);
        return parsed.success ? parsed.data.port : null;
      },
      async close() {
        await disable(AbortSignal.timeout(STREAM_CLOSE_MS));
        checkedAt = null;
        held = false;
      },
      async navigate(tool, signal) {
        if (held) await client.call(tool, {}, signal);
      },
      async focusedField(signal) {
        if (!held) return null;
        const result = await client.call(
          "agent_browser_eval",
          { script: FOCUSED_FIELD_SCRIPT },
          AbortSignal.any([signal, AbortSignal.timeout(FOCUSED_FIELD_MS)]),
        );
        return result.ok ? focusedField(textOf(result.data, ["result", "value"])) : null;
      },
    },
    async call(tool, args, signal) {
      if (tool === "agent_browser_close") {
        checkedAt = null;
        held = false;
        return client.call(tool, args, signal);
      }
      if (held) return IN_CONTROL;
      const fresh = checkedAt !== null && now() - checkedAt < STREAM_RECHECK_MS;
      if (!fresh || INPUT_TOOLS.has(tool)) {
        const closed = await disable(signal);
        if (!closedAnswer(closed)) {
          checkedAt = null;
          return closed.ok || closed.code === "stopped" ? closed : STREAM_OPEN;
        }
        checkedAt = now();
      }
      return client.call(tool, args, signal);
    },
  };
}
