import type { EntityKind, StepRole } from "@ui/lib/flow-vocabulary";
import { cn } from "@ui/lib/utils";
import { KindIcon } from "./kind-icon";

export type FlowNodeSize = "mini" | "large";

export function FlowNode({
  role,
  kind,
  size = "large",
  label,
  className,
}: {
  role: StepRole;
  kind: EntityKind;
  size?: FlowNodeSize;
  label?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <KindIcon
      kind={kind}
      token={role}
      size={size === "mini" ? "xs" : "sm"}
      label={label}
      className={cn(size === "large" && role === "agent" && "w-9", className)}
    />
  );
}
