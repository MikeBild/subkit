import type { ToolPart } from "@/components/ai-elements/tool";

export interface ExpiredRequest {
  question: string | null;
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const HANDLED_BY_SUBKIT: ReadonlySet<unknown> = new Set([
  "local_confirmation_expired",
  "handover_expired",
  "handover_time_limit",
]);

const ANSWERED_STATES = new Set<ToolPart["state"]>(["output-available", "output-denied"]);

function expiredOutput(output: Record<string, unknown>): boolean {
  return (output.abandoned === true && output.outcome === "expired") || output.status === "timeout";
}

export function expiredRequest(tool: ToolPart): ExpiredRequest | null {
  if (!ANSWERED_STATES.has(tool.state)) return null;
  const output = tool.output;
  if (!record(output) || !expiredOutput(output)) return null;
  if (HANDLED_BY_SUBKIT.has(output.reason)) return null;
  const input = record(tool.input) ? tool.input : {};
  const question = typeof input.question === "string" ? input.question.trim() : "";
  return { question: question || null };
}

export function askAgainCallId(tools: readonly ToolPart[]): string | null {
  const last = tools.at(-1);
  return last && expiredRequest(last) ? last.toolCallId : null;
}
