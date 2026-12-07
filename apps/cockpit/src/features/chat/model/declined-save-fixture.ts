import { HANDOFF_CARD_LINES } from "@shared/i18n/handoff-card-lines.ts";

const AT = "2026-12-05T10:00:00.000Z";

const step = (id: string, tool: string, outcome = "ok") => ({
  id: `msg-${id}`,
  role: "assistant",
  parts: [
    { type: "tool_call", call_id: id, tool, input: {} },
    { type: "tool_result", call_id: id, output: { ok: outcome === "ok" }, outcome },
  ],
  model: null,
  created_at: AT,
});

const empty = (id: string) => ({ id, role: "tool", parts: [], model: null, created_at: AT });

export const DECLINED_SAVE_USAGE = {
  tokens: 145339,
  by_model: [{ model: "gpt-5.6-sol", tokens: 145339 }],
  cost: null,
};

export const DECLINED_SAVE_MESSAGES = [
  {
    id: "msg-user",
    role: "user",
    parts: [
      {
        type: "text",
        text: "Create an OAuth connector sofakit-oauth-test for the SofaKit API with client credentials, follow the MCP server setup skill and save it as a draft after you checked it.",
      },
    ],
    model: null,
    created_at: AT,
  },
  {
    id: "msg-intro",
    role: "assistant",
    parts: [
      {
        type: "text",
        text: "I’ll create “sofakit-oauth-test” as an OAuth connector draft. First I load the setup guidance, then I start the draft, inspect and validate it before saving it for your confirmation.",
      },
      { type: "tool_call", call_id: "c1", tool: "load_skill", input: {} },
      { type: "tool_result", call_id: "c1", output: { ok: true }, outcome: "ok" },
    ],
    model: null,
    created_at: AT,
  },
  empty("tool-1"),
  step("c2", "load_skill"),
  empty("tool-2"),
  step("c3", "start_connector_from_description"),
  empty("tool-3"),
  step("c4", "inspect_connector_draft"),
  empty("tool-4"),
  step("c5", "validate_connector_draft"),
  empty("tool-5"),
  step("c6", "save_connector_draft", "denied"),
  {
    id: "msg-filler",
    role: "assistant",
    parts: [{ type: "text", text: HANDOFF_CARD_LINES.en.confirm }],
    model: null,
    created_at: AT,
  },
];
