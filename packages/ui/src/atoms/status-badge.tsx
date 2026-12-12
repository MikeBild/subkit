import {
  STATUS_ICON,
  STATUS_MOTION,
  STATUS_TONE,
  type StatusState,
  type StatusTone,
  statusWord,
} from "@ui/lib/status-vocabulary";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";

const TONE_CLASS = {
  info: "border-accent/40 bg-accent/10 text-info-ink",
  accent: "border-role-agent-line bg-role-agent text-role-agent-ink",
  warn: "border-warning/50 bg-warning/10 text-warning-ink",
  ok: "border-success/40 bg-success/10 text-success-ink",
  error: "border-destructive/40 bg-destructive/10 text-destructive-ink",
  neutral: "border-border bg-secondary text-muted-foreground",
} as const satisfies Record<StatusTone, string>;

const MOTION_CLASS = {
  pulse: "animate-pulse",
  spin: "animate-spin",
  none: "",
} as const satisfies Record<(typeof STATUS_MOTION)[StatusState], string>;

export function StatusBadge({
  state,
  detail,
  className,
}: {
  state: StatusState;
  detail?: string | undefined;
  className?: string | undefined;
}) {
  const { lang } = useI18n();
  const Icon = STATUS_ICON[state];
  return (
    <span
      data-slot="status-badge"
      data-state={state}
      className={cn(
        "inline-flex h-6 max-w-full min-w-0 items-center gap-1.5 rounded-full border px-2 text-xs font-medium",
        TONE_CLASS[STATUS_TONE[state]],
        className,
      )}
    >
      <Icon aria-hidden className={cn("size-3 shrink-0", MOTION_CLASS[STATUS_MOTION[state]])} />
      <span className="truncate">
        {statusWord(state, lang)}
        {detail ? ` · ${detail}` : ""}
      </span>
    </span>
  );
}
