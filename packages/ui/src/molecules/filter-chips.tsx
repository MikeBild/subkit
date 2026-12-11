import { cn } from "@ui/lib/utils";

export interface FilterChip {
  id: string;
  label: string;
  count?: number | undefined;
  pressed: boolean;
  dot?: string | undefined;
  testId?: string | undefined;
}

export function FilterChips({
  chips,
  onChange,
  label,
  className,
}: {
  chips: readonly FilterChip[];
  onChange(id: string): void;
  label: string;
  className?: string | undefined;
}) {
  return (
    <fieldset
      aria-label={label}
      data-slot="filter-chips"
      className={cn("m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0", className)}
    >
      {chips.map((chip) => (
        <button
          key={chip.id}
          type="button"
          aria-pressed={chip.pressed}
          data-testid={chip.testId}
          onClick={() => onChange(chip.id)}
          className={cn(
            "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors",
            chip.pressed
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input bg-background text-foreground hover:bg-secondary",
          )}
        >
          {chip.dot ? (
            <span
              aria-hidden
              className={cn(
                "size-2 rounded-full",
                chip.pressed ? "bg-primary-foreground" : chip.dot,
              )}
            />
          ) : null}
          <span>{chip.label}</span>
          {chip.count !== undefined ? (
            <span className={cn("tabular-nums", !chip.pressed && "text-muted-foreground")}>
              {chip.count}
            </span>
          ) : null}
        </button>
      ))}
    </fieldset>
  );
}
