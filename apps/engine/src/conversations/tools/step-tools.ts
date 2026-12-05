import type { ToolContext } from "./index.ts";

/**
 * The tools the model can call in the current step. A loop step publishes its final tool set
 * on the context; outside a loop step (direct MCP calls, tests) the turn palette stands in.
 * `undefined` means no tool set is known.
 */
export function stepToolNames(
  ctx: Pick<ToolContext, "stepToolNames" | "availableToolNames">,
): ReadonlySet<string> | undefined {
  return ctx.stepToolNames ?? ctx.availableToolNames;
}
