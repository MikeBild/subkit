import type { ToolPart } from "@/components/ai-elements/tool";
import { asToolPart, toolNameOf, toolPartVerdict, withToolResult } from "./tool-parts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RUN_TOOLS = new Set(["run_task", "get_task_run"]);

export interface RunRef {
  taskId: string;
  taskRunId: string;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function uuid(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null;
}

export function runRefOf(tool: ToolPart): RunRef | null {
  if (!RUN_TOOLS.has(toolNameOf(tool)) || tool.state !== "output-available") return null;
  const outer = record(tool.output);
  const data = record(outer?.data) ?? outer;
  const run = record(data?.task_run) ?? record(data?.run) ?? data;
  const taskId = uuid(run?.task_id);
  const taskRunId = uuid(run?.task_run_id) ?? uuid(run?.id);
  return taskId && taskRunId ? { taskId, taskRunId } : null;
}

export function isCannotHelp(tool: ToolPart): boolean {
  return toolNameOf(tool) === "cannot_help";
}

export function abstained(tool: ToolPart): boolean {
  if (!isCannotHelp(tool) || tool.state !== "output-available") return false;
  if (toolPartVerdict(tool).outcome === "error") return false;
  const outer = record(tool.output);
  const output = record(outer?.data) ?? outer;
  return outer?.ok !== false && output?.error_code === undefined;
}

export interface Abstention {
  reason: string | null;
  suggestion: string | null;
}

function sentence(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function abstentionOf(tool: ToolPart): Abstention {
  const outer = record(tool.output);
  const output = record(outer?.data) ?? outer;
  const input = record(tool.input);
  return {
    reason: sentence(output?.reason) ?? sentence(input?.reason),
    suggestion: sentence(output?.suggest_alternative) ?? sentence(input?.suggest_alternative),
  };
}

export interface AbstentionRepeat {
  reason: boolean;
  suggestion: boolean;
}

interface SpokenMessage {
  role: string;
  parts: readonly unknown[];
}

function plain(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function spokenText(message: SpokenMessage): string {
  return message.parts
    .map((part) => {
      const text = record(part)?.text;
      return typeof part === "string" ? part : typeof text === "string" ? text : "";
    })
    .join(" ");
}

export function repeatedAbstentions(
  messages: readonly SpokenMessage[],
): ReadonlyMap<string, AbstentionRepeat> {
  const repeats = new Map<string, AbstentionRepeat>();
  messages.forEach((message, index) => {
    if (message.role !== "assistant") return;
    const tools = message.parts
      .map((part) => {
        const called = asToolPart(part);
        return called ? withToolResult(called, message.parts) : null;
      })
      .filter((tool): tool is ToolPart => tool !== null && abstained(tool));
    if (tools.length === 0) return;
    const following = messages.slice(index);
    const end = following.findIndex((later) => later.role === "user");
    const said = plain(
      (end === -1 ? following : following.slice(0, end)).map(spokenText).join(" "),
    );
    if (!said) return;
    for (const tool of tools) {
      const { reason, suggestion } = abstentionOf(tool);
      const repeat = {
        reason: reason !== null && said.includes(plain(reason)),
        suggestion: suggestion !== null && said.includes(plain(suggestion)),
      };
      if (repeat.reason || repeat.suggestion) repeats.set(tool.toolCallId, repeat);
    }
  });
  return repeats;
}

export function asksRunApproval(tool: ToolPart): boolean {
  if (!isCannotHelp(tool)) return false;
  const input = record(tool.input);
  const outer = record(tool.output);
  const output = record(outer?.data) ?? outer;
  const capability = [input?.missing_capability, output?.missing_capability]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
  return /approv/i.test(capability) && /task|run/i.test(capability);
}

export function runApprovalAnchors(tools: readonly ToolPart[]): Map<string, RunRef> {
  const byRun = new Map<string, string>();
  const refs = new Map<string, RunRef>();
  let latest: RunRef | null = null;
  for (const tool of tools) {
    const ref = runRefOf(tool);
    if (ref) {
      latest = ref;
      if (toolNameOf(tool) === "run_task") {
        byRun.set(ref.taskRunId, tool.toolCallId);
        refs.set(ref.taskRunId, ref);
      }
      continue;
    }
    if (latest && asksRunApproval(tool)) {
      byRun.set(latest.taskRunId, tool.toolCallId);
      refs.set(latest.taskRunId, latest);
    }
  }
  const anchors = new Map<string, RunRef>();
  for (const [runId, callId] of byRun) {
    const ref = refs.get(runId);
    if (ref) anchors.set(callId, ref);
  }
  return anchors;
}
