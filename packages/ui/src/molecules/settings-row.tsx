import { IconTile } from "@ui/atoms/icon-tile";
import { Label } from "@ui/atoms/label";
import { Skel, Skeleton } from "@ui/atoms/skeleton";
import { cn } from "@ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

const ROW = "py-3";
const ROW_LINE = "flex flex-wrap items-center gap-3";
const ROW_LABEL = "min-w-0 flex-1 basis-40";
const ROW_CONTROL = "ml-auto max-w-full";

export function SettingsRow({
  id,
  label,
  rawLabel = false,
  hint,
  icon,
  children,
  below,
  phase = "ready",
  className,
  controlClassName,
  testId,
}: {
  id?: string | undefined;
  label: ReactNode;
  rawLabel?: boolean | undefined;
  hint?: ReactNode;
  icon?: LucideIcon | undefined;
  children?: ReactNode;
  below?: ReactNode;
  phase?: "blank" | "skeleton" | "ready";
  className?: string | undefined;
  controlClassName?: string | undefined;
  testId?: string | undefined;
}) {
  const loading = phase !== "ready";
  const region = (content: ReactNode, regionClass: string, iconRegion = false) => (
    <div className={cn("relative", regionClass)}>
      <div
        className={cn(loading && "invisible")}
        inert={loading}
        aria-hidden={loading || undefined}
      >
        {content}
      </div>
      {phase === "skeleton" && (
        <div aria-hidden className="absolute inset-0 flex items-center">
          {iconRegion ? <Skel.Block className="size-8 rounded-lg" /> : <Skel.Line />}
        </div>
      )}
    </div>
  );
  return (
    <div
      className={cn(ROW, className)}
      aria-busy={loading}
      data-slot="settings-row"
      data-testid={testId}
    >
      <div className={ROW_LINE}>
        {icon && region(<IconTile icon={icon} size="md" />, "shrink-0", true)}
        {region(
          <>
            {rawLabel ? label : <Label htmlFor={id}>{label}</Label>}
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          </>,
          ROW_LABEL,
        )}
        {children !== undefined &&
          region(
            <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>,
            cn(ROW_CONTROL, controlClassName),
          )}
      </div>
      {below ? <div className={cn("mt-3", icon && "pl-11")}>{below}</div> : null}
    </div>
  );
}

export function SettingsRowSkeleton({
  icon = false,
  hint = true,
  control = "switch",
  className,
  controlClassName,
}: {
  icon?: boolean | undefined;
  hint?: boolean | undefined;
  control?: "switch" | "select" | "none" | undefined;
  className?: string | undefined;
  controlClassName?: string | undefined;
}) {
  return (
    <div aria-hidden data-slot="settings-row-skeleton" className={cn(ROW, className)}>
      <div className={ROW_LINE}>
        {icon ? <Skeleton className="size-8 shrink-0 rounded-lg" /> : null}
        <div className={cn(ROW_LABEL, "flex flex-col gap-1")}>
          <Skeleton className="h-4 w-40 max-w-full" />
          {hint ? <Skeleton className="h-3 w-56 max-w-full" /> : null}
        </div>
        {control === "none" ? null : (
          <div className={cn(ROW_CONTROL, "flex justify-end", controlClassName)}>
            {control === "switch" ? (
              <Skeleton className="h-5 w-9 rounded-full" />
            ) : (
              <Skeleton className="h-10 w-full min-w-32 rounded-control" />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
