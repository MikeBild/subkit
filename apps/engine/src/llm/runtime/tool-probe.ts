import { z } from "zod";

export function answerCallsTool(json: unknown): boolean {
  const choices = (json as { choices?: unknown } | null)?.choices;
  if (!Array.isArray(choices)) return false;
  const calls = (choices[0] as { message?: { tool_calls?: unknown } } | undefined)?.message
    ?.tool_calls;
  if (!Array.isArray(calls) || calls.length !== 1) return false;
  const call = calls[0]?.function;
  return isPingCall(call?.name, call?.arguments);
}

export function isPingCall(name: unknown, input: unknown) {
  if (name !== "ping" || typeof input !== "string") return false;
  try {
    return z.object({}).strict().safeParse(JSON.parse(input)).success;
  } catch {
    return false;
  }
}

export const PROBE_MESSAGE = "Call the ping tool now.";

export function toolProbeRequest(model: string) {
  return {
    model,
    messages: [{ role: "user", content: PROBE_MESSAGE }],
    tools: [
      {
        type: "function",
        function: {
          name: "ping",
          description: "Answers that the model can call tools.",
          parameters: { type: "object", properties: {} },
        },
      },
    ],
    tool_choice: "required",
    max_tokens: 64,
  };
}
