import { describe, expect, test } from "bun:test";
import { TurnStream } from "../adapters/chat-sdk/stream.ts";
import { commandStyle, parseChatCommand, runPrompt, supportPrompt } from "../commands.ts";
import type { ChannelGateway } from "../gateway.ts";
import { CHANNEL_NOTICES } from "../i18n/channel-notices.ts";
import { acknowledge, keepTyping, TYPING_REFRESH_MS } from "../turn-feedback.ts";

const TARGET = { tenant_id: "t1", workspace_id: "w", channel_id: "c" };

describe("parseChatCommand", () => {
  test("reads the Slack /subkit verbs and the bare Telegram commands alike", () => {
    for (const text of ["/subkit status", "/status", "/status@subkit_bot", "/STATUS", "status"])
      expect(parseChatCommand(text)).toEqual({ verb: "status" });
    for (const text of ["/subkit new", "/new", "/reset", "new"])
      expect(parseChatCommand(text)).toEqual({ verb: "new" });
    expect(parseChatCommand("/help")).toEqual({ verb: "help" });
    expect(parseChatCommand("/subkit help")).toEqual({ verb: "help" });
  });

  test("run takes the workflow and key=value arguments", () => {
    const parsed = parseChatCommand("/run weekly-report region=eu force=true stray");
    expect(parsed).toEqual({
      verb: "run",
      workflow: "weekly-report",
      args: { region: "eu", force: "true" },
    });
    if (parsed?.verb !== "run") throw new Error("not a run");
    expect(runPrompt(parsed)).toBe("run weekly-report with region=eu force=true");
    expect(parseChatCommand("/subkit run")).toEqual({ verb: "run", workflow: "", args: {} });
  });

  test("support needs the slash so a plain sentence stays a chat message", () => {
    expect(parseChatCommand("/support the export times out")).toEqual({
      verb: "support",
      problem: "the export times out",
    });
    expect(parseChatCommand("support is great")).toBeNull();
    expect(parseChatCommand("status of the export please")).toBeNull();
    expect(supportPrompt("x")).toContain("report_problem");
  });

  test("ordinary sentences that start with a verb stay chat messages", () => {
    expect(parseChatCommand("New customer onboarding?")).toBeNull();
    expect(parseChatCommand("new customer onboarding")).toBeNull();
    expect(parseChatCommand("Help me write a workflow")).toBeNull();
    expect(parseChatCommand("help me write a workflow")).toBeNull();
    expect(parseChatCommand("Run the weekly report")).toBeNull();
    expect(parseChatCommand("Status")).toBeNull();
    expect(parseChatCommand("subkit run weekly")).toEqual({
      verb: "run",
      workflow: "weekly",
      args: {},
    });
  });

  test("a mention prefix is ignored and free text is no command", () => {
    expect(parseChatCommand("<@U123> /status")).toEqual({ verb: "status" });
    expect(parseChatCommand("how many runs failed today?")).toBeNull();
  });

  test("help lists the platform's own command form in both languages", () => {
    expect(commandStyle("slack")).toBe("subkit");
    expect(commandStyle("telegram")).toBe("bare");
    expect(CHANNEL_NOTICES.en.help("subkit")).toContain("`/subkit status`");
    expect(CHANNEL_NOTICES.de.help("bare")).toContain("`/support <problem>`");
  });
});

describe("turn feedback", () => {
  test("typing renews every few seconds", () => {
    expect(TYPING_REFRESH_MS).toBeLessThan(5_000);
  });

  test("typing repeats until the turn stops it", async () => {
    let ticks = 0;
    const gateway: ChannelGateway = {
      platform: "telegram",
      send: async () => ({ platform_message_id: "x" }),
      update: async () => {},
      typing: async () => {
        ticks += 1;
      },
    };
    const stop = keepTyping(gateway, TARGET, 5);
    await Bun.sleep(30);
    stop();
    const stopped = ticks;
    await Bun.sleep(20);
    expect(ticks).toBeGreaterThanOrEqual(2);
    expect(ticks).toBe(stopped);
  });

  test("a gateway without typing or reactions is left alone", async () => {
    const gateway: ChannelGateway = {
      platform: "google_chat",
      send: async () => ({ platform_message_id: "x" }),
      update: async () => {},
    };
    keepTyping(gateway, TARGET)();
    await acknowledge(gateway, TARGET, "m1", "done");
  });

  test("acknowledging needs the message and swallows channel errors", async () => {
    const seen: string[] = [];
    const gateway: ChannelGateway = {
      platform: "slack",
      send: async () => ({ platform_message_id: "x" }),
      update: async () => {},
      acknowledge: async (_target, id, state) => {
        seen.push(`${id}:${state}`);
        throw new Error("rate limited");
      },
    };
    await acknowledge(gateway, TARGET, undefined, "done");
    await acknowledge(gateway, TARGET, "m1", "failed");
    expect(seen).toEqual(["m1:failed"]);
  });
});

describe("TurnStream", () => {
  test("turns preparing and composing activity into plan updates without repeats", async () => {
    const stream = new TurnStream();
    stream.push({ type: "activity", phase: "preparing", label: "loading context" });
    stream.push({ type: "activity", phase: "preparing", label: "loading context" });
    stream.push({ type: "activity", phase: "tool", label: "calling crm" });
    stream.push({ type: "tool_call_start", call_id: "c1", tool: "run_workflow" });
    stream.push({ type: "activity", phase: "composing", label: "writing the answer" });
    stream.push({ type: "text_delta", text: "Done." });
    stream.close();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    expect(chunks).toEqual([
      { type: "plan_update", title: "loading context" },
      { type: "task_update", id: "c1", title: "run_workflow", status: "in_progress" },
      { type: "plan_update", title: "writing the answer" },
      { type: "markdown_text", text: "Done." },
    ]);
  });
});
