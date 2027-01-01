const MAX_TOOL_NAME_LENGTH = 64;

export type CallRejection = "not_offered" | "input_rejected";

export function storableToolName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, MAX_TOOL_NAME_LENGTH) || "unknown_tool";
}

export function rejectedCallOutput(tool: string, rejection: CallRejection) {
  return rejection === "not_offered"
    ? {
        ok: false,
        error_code: "tool_not_offered",
        message: `${tool} was not available in this step, so it did not run and changed nothing.`,
        next_best_actions: ["search_available_tools"],
      }
    : {
        ok: false,
        error_code: "tool_input_rejected",
        message: `${tool} did not accept the given arguments, so it did not run and changed nothing.`,
        next_best_actions: [tool],
      };
}
