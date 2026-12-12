import {
  ENTITY_ICON,
  ENTITY_TOKEN,
  type EntityKind,
  type FlowToken,
  TOKEN_CLASS,
} from "@ui/lib/flow-vocabulary";
import { cn } from "@ui/lib/utils";

const BOX = {
  xs: "size-5 rounded-[5px]",
  sm: "size-7 rounded-md",
  md: "size-8 rounded-lg",
  lg: "size-10 rounded-lg",
} as const;
const GLYPH = { xs: "size-3", sm: "size-4", md: "size-4", lg: "size-5" } as const;

export type KindIconSize = keyof typeof BOX;

export function KindIcon({
  kind,
  token,
  size = "md",
  shape = "square",
  label,
  className,
}: {
  kind: EntityKind;
  token?: FlowToken | undefined;
  size?: KindIconSize;
  shape?: "square" | "circle";
  label?: string | undefined;
  className?: string | undefined;
}) {
  const Icon = ENTITY_ICON[kind];
  const a11y = label
    ? ({ role: "img", "aria-label": label } as const)
    : ({ "aria-hidden": true } as const);
  return (
    <span
      {...a11y}
      data-slot="kind-icon"
      data-kind={kind}
      className={cn(
        "inline-flex shrink-0 items-center justify-center border",
        BOX[size],
        shape === "circle" && "rounded-full",
        TOKEN_CLASS[token ?? ENTITY_TOKEN[kind]],
        className,
      )}
    >
      <Icon className={GLYPH[size]} aria-hidden />
    </span>
  );
}
