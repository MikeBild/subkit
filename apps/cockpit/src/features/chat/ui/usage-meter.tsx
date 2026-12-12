import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/molecules/tooltip";
import type { ConversationDetail } from "@/api/client";
import { formatMoney, LOCALE_TAGS, type Locale, type Translate } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

type Usage = NonNullable<ConversationDetail["usage"]>;

export function compactTokens(tokens: number, locale: Locale, t: Translate): string {
  const one = (value: number) =>
    new Intl.NumberFormat(LOCALE_TAGS[locale], { maximumFractionDigits: 1 }).format(value);
  if (tokens >= 1_000_000) return t("chat.usage.million", { value: one(tokens / 1_000_000) });
  if (tokens >= 1_000)
    return t("chat.usage.thousand", {
      value: one(tokens >= 10_000 ? Math.round(tokens / 1000) : Math.round(tokens / 100) / 10),
    });
  return new Intl.NumberFormat(LOCALE_TAGS[locale]).format(tokens);
}

export function UsageMeter({ usage }: { usage: Usage | null | undefined }) {
  const { t, locale } = useI18n();
  if (!usage || usage.tokens <= 0) return null;
  const amount = compactTokens(usage.tokens, locale, t);
  const number = new Intl.NumberFormat(LOCALE_TAGS[locale]);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="shrink-0 cursor-default rounded-sm text-xs whitespace-nowrap text-muted-foreground tabular-nums"
          data-testid="chat-usage"
        >
          {t("chat.usage.tokens", { amount })}
        </button>
      </TooltipTrigger>
      <TooltipContent>
        <span className="grid gap-0.5" data-testid="chat-usage-detail">
          {usage.by_model.map((entry) => (
            <span key={entry.model}>
              {entry.model} · {t("chat.usage.tokens", { amount: number.format(entry.tokens) })}
            </span>
          ))}
          <span>
            {usage.cost
              ? t("chat.usage.cost", {
                  cost: formatMoney(locale, usage.cost.amount, usage.cost.currency),
                })
              : t("chat.usage.costUnknown")}
          </span>
        </span>
      </TooltipContent>
    </Tooltip>
  );
}
