import type { ToolPart } from "@/components/ai-elements/tool";

export interface ExpiredRequest {
  question: string | null;
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function expiredRequest(tool: ToolPart): ExpiredRequest | null {
  if (tool.state !== "output-available") return null;
  const output = tool.output;
  if (!record(output) || output.abandoned !== true || output.outcome !== "expired") return null;
  if (output.reason === "local_confirmation_expired") return null;
  const input = record(tool.input) ? tool.input : {};
  const question = typeof input.question === "string" ? input.question.trim() : "";
  return { question: question || null };
}

export function askAgainCallId(tools: readonly ToolPart[]): string | null {
  const last = tools.at(-1);
  return last && expiredRequest(last) ? last.toolCallId : null;
}
