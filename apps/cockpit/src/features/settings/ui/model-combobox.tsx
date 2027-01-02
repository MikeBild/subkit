import { roundedReplyCost } from "@shared/ai-setup.ts";
import { cn } from "@ui/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@ui/molecules/popover";
import { Check, ChevronsUpDown } from "lucide-react";
import { type KeyboardEvent, useId, useMemo, useRef, useState } from "react";
import type { AiSetupConnection, AiSetupModel, AiSetupTarget } from "@/api/ai-setup";
import { Input } from "@/components/cockpit/patterns/controls";
import { useI18n } from "@/lib/i18n-context";

type T = ReturnType<typeof useI18n>["t"];

export function replyCostText(amount: number, currency: string, locale: string): string {
  const rounded = roundedReplyCost(amount);
  const digits = rounded < 0.01 && rounded > 0 ? 3 : 2;
  try {
    return new Intl.NumberFormat(locale === "de" ? "de-DE" : "en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(rounded);
  } catch {
    return `${rounded.toFixed(digits)} ${currency}`;
  }
}

function moneyPerMillion(amount: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale === "de" ? "de-DE" : "en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 3,
    }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

export function modelPriceLine(model: AiSetupModel, locale: string, t: T): string {
  if (!model.price || model.typical_reply_cost === null) return t("aiSetup.model.unknownPrice");
  const { currency } = model.price;
  return t("aiSetup.model.perReply", {
    amount: replyCostText(model.typical_reply_cost, currency, locale),
  });
}

export function modelMillionLine(model: AiSetupModel, locale: string, t: T): string | null {
  if (!model.price) return null;
  const { currency } = model.price;
  return t("aiSetup.model.perMillion", {
    in: moneyPerMillion(model.price.input_per_mtok, currency, locale),
    out: moneyPerMillion(model.price.output_per_mtok, currency, locale),
  });
}

export function ModelBadges({ model, t }: { model: AiSetupModel; t: T }) {
  const badges = [
    model.recommended ? t("aiSetup.model.recommended") : null,
    model.economical ? t("aiSetup.model.economical") : null,
    model.capable ? t("aiSetup.model.capable") : null,
  ].filter((badge): badge is string => badge !== null);
  if (!badges.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {badges.map((badge) => (
        <span
          key={badge}
          className="rounded-full border px-1.5 py-px text-xs text-muted-foreground"
        >
          {badge}
        </span>
      ))}
    </span>
  );
}

function keyOf(target: AiSetupTarget): string {
  return `${target.connection_id}/${target.model}`;
}

export function ModelCombobox({
  models,
  connections,
  value,
  onChange,
  disabled = false,
  testId,
  label,
}: {
  models: readonly AiSetupModel[];
  connections: readonly AiSetupConnection[];
  value: AiSetupTarget | null;
  onChange(next: AiSetupTarget): void;
  disabled?: boolean;
  testId: string;
  label: string;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const search = useRef<HTMLInputElement>(null);
  const selected = value ? (models.find((model) => keyOf(model) === keyOf(value)) ?? null) : null;
  const providerOf = (id: string) =>
    connections.find((connection) => connection.id === id)?.label ?? "";
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [...models];
    return models.filter((model) =>
      `${model.name} ${model.model} ${providerOf(model.connection_id)}`
        .toLowerCase()
        .includes(needle),
    );
  }, [models, query, connections]);
  const groups = connections
    .map((connection) => ({
      connection,
      items: filtered.filter((model) => model.connection_id === connection.id),
    }))
    .filter((group) => group.items.length > 0);
  const typed = query.trim();
  const custom: AiSetupModel[] =
    typed && !models.some((model) => model.model === typed)
      ? connections
          .filter((connection) => connection.status === "ok" || connection.status === "unsupported")
          .map((connection) => ({
            connection_id: connection.id,
            model: typed,
            name: t("aiSetup.model.useCustom", { model: typed, provider: connection.label }),
            recommended: false,
            economical: false,
            capable: false,
            price: null,
            typical_reply_cost: null,
          }))
      : [];
  const flat = [...groups.flatMap((group) => group.items), ...custom];

  function choose(model: AiSetupModel) {
    onChange({ connection_id: model.connection_id, model: model.model });
    setOpen(false);
    setQuery("");
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, flat.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const model = flat[active];
      if (model) choose(model);
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setActive(Math.max(0, selected ? flat.indexOf(selected) : 0));
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={label}
          aria-haspopup="listbox"
          aria-expanded={open}
          data-testid={testId}
          className="flex min-h-11 w-full items-center gap-3 rounded-md border bg-background px-3 py-2 text-left text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
        >
          {selected ? (
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span
                className="truncate font-medium"
                title={`${selected.name} · ${providerOf(selected.connection_id)}`}
              >
                {selected.name}
                <span className="font-normal text-muted-foreground">
                  {" · "}
                  {providerOf(selected.connection_id)}
                </span>
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {modelPriceLine(selected, locale, t)}
              </span>
            </span>
          ) : (
            <span className="min-w-0 flex-1 wrap-anywhere text-muted-foreground">
              {value ? value.model : t("aiSetup.model.placeholder")}
            </span>
          )}
          <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-72 p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          search.current?.focus();
        }}
      >
        <div className="border-b p-2">
          <Input
            ref={search}
            role="combobox"
            aria-label={t("aiSetup.model.search")}
            aria-controls={listId}
            aria-expanded={open}
            aria-activedescendant={flat[active] ? `${listId}-${active}` : undefined}
            placeholder={t("aiSetup.model.search")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKey}
            data-testid={`${testId}-search`}
          />
        </div>
        <div id={listId} role="listbox" aria-label={label} className="max-h-80 overflow-y-auto p-1">
          {flat.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              {t("aiSetup.model.none")}
            </p>
          ) : (
            groups.map((group) => (
              <div key={group.connection.id}>
                <p
                  aria-hidden="true"
                  className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground"
                >
                  {group.connection.label}
                </p>
                {group.items.map((model) => {
                  const index = flat.indexOf(model);
                  const isSelected = selected ? keyOf(selected) === keyOf(model) : false;
                  return (
                    <div
                      key={keyOf(model)}
                      id={`${listId}-${index}`}
                      role="option"
                      aria-selected={isSelected}
                      aria-label={`${model.name}, ${group.connection.label}, ${modelPriceLine(model, locale, t)}`}
                      tabIndex={-1}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => choose(model)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") choose(model);
                      }}
                      data-testid={`${testId}-option-${model.model}`}
                      className={cn(
                        "flex cursor-pointer items-start gap-2 rounded-sm px-2 py-2 text-sm",
                        index === active && "bg-muted",
                      )}
                    >
                      <Check
                        aria-hidden="true"
                        className={cn("mt-0.5 size-4 shrink-0", !isSelected && "invisible")}
                      />
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{model.name}</span>
                          <ModelBadges model={model} t={t} />
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {modelPriceLine(model, locale, t)}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            ))
          )}
          {custom.map((model) => {
            const index = flat.indexOf(model);
            return (
              <div
                key={`custom-${keyOf(model)}`}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={false}
                tabIndex={-1}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(model)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") choose(model);
                }}
                data-testid={`${testId}-custom-${model.connection_id}`}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-sm px-2 py-2 text-sm",
                  index === active && "bg-muted",
                )}
              >
                <Check aria-hidden="true" className="invisible size-4 shrink-0" />
                {model.name}
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
