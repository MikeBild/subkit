import type { ToolContext } from "./index.ts";

export function stepToolNames(
  ctx: Pick<ToolContext, "stepToolNames" | "availableToolNames">,
): ReadonlySet<string> | undefined {
  return ctx.stepToolNames ?? ctx.availableToolNames;
}
