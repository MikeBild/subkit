import { Checkbox } from "@ui/atoms/checkbox";
import { Check } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button, ChatCard, Spinner } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { hideTechnicalIdentifiers } from "@/lib/presentation";
import { useNow } from "@/lib/use-now";
import { type ChatChoice, type ChoiceAnswer, canSendMany } from "../model/choice";
import type { DecisionFailure } from "../model/decision-failure";
import { DecisionFailureNotice } from "./decision-failure-notice";
import { ChatHandoverCard } from "./handover-card";

const OPTION_CLASS =
  "flex min-h-10 w-full cursor-pointer items-start gap-2 rounded-md border px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=checked]:border-foreground/40 data-[state=checked]:bg-muted";

interface ChoiceCardProps {
  choice: ChatChoice;
  busy: boolean;
  locked?: boolean;
  error: DecisionFailure | false;
  onAnswer: (id: string, answer: ChoiceAnswer) => void;
  testId: string;
}

export function ChatChoiceCard(props: ChoiceCardProps) {
  const { handover } = props.choice;
  return handover ? (
    <ChatHandoverCard {...props} handover={handover} />
  ) : (
    <OptionsCard {...props} />
  );
}

function OptionsCard({ choice, busy, locked = false, error, onAnswer, testId }: ChoiceCardProps) {
  const { t } = useI18n();
  const [value, setValue] = useState<string>("");
  const [picked, setPicked] = useState<string[]>([]);
  const fieldId = useId();
  const now = useNow();
  useEffect(() => {
    setValue("");
    setPicked([]);
  }, [choice.id]);
  const deadline = Date.parse(choice.expiresAt);
  const expired = !Number.isFinite(deadline) || deadline <= now;
  const readable = (text: string) =>
    hideTechnicalIdentifiers(text, t("tool.referenceHiddenInline"));
  const disabled = busy || expired || locked;
  const ready = canSendMany(choice, picked.length);
  const answer: ChoiceAnswer = {
    kind: "many",
    values: choice.options.flatMap((o) => (picked.includes(o.value) ? [o.value] : [])),
  };
  const toggle = (option: string, on: boolean) =>
    setPicked((current) =>
      on ? [...current.filter((v) => v !== option), option] : current.filter((v) => v !== option),
    );
  return (
    <ChatCard
      testId={testId}
      title={t("chat.choice.title")}
      line={readable(choice.question)}
      action={
        <div className="flex flex-wrap items-center gap-2">
          {choice.multiple ? (
            <Button
              disabled={disabled || !ready}
              onClick={() => onAnswer(choice.id, answer)}
              data-testid={`${testId}-submit`}
            >
              {busy && <Spinner aria-hidden="true" aria-label={undefined} />}
              {t(busy ? "chat.decision.processing" : "chat.choice.submit")}
            </Button>
          ) : busy ? (
            <span
              role="status"
              className="inline-flex items-center gap-2 text-sm text-muted-foreground"
              data-testid={`${testId}-sending`}
            >
              <Spinner aria-hidden="true" aria-label={undefined} />
              {t("chat.decision.processing")}
            </span>
          ) : null}
          <Button
            variant="ghost"
            disabled={disabled}
            onClick={() => onAnswer(choice.id, { kind: "dismiss" })}
            data-testid={`${testId}-dismiss`}
          >
            {t("chat.choice.dismiss")}
          </Button>
        </div>
      }
    >
      {choice.multiple ? (
        <fieldset
          className="flex flex-col gap-2"
          disabled={disabled}
          data-testid={`${testId}-select`}
        >
          <legend className="sr-only">{t("chat.choice.selectMany")}</legend>
          {choice.options.map((option, index) => {
            const on = picked.includes(option.value);
            return (
              <label
                key={option.value}
                htmlFor={`${fieldId}-${index}`}
                className="flex min-h-10 w-full cursor-pointer items-start gap-2 rounded-md border px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted has-[[data-state=checked]]:border-foreground/40 has-[[data-state=checked]]:bg-muted"
                data-testid={`${testId}-option-${option.value}`}
              >
                <Checkbox
                  id={`${fieldId}-${index}`}
                  checked={on}
                  onCheckedChange={(next) => toggle(option.value, next === true)}
                  disabled={disabled}
                  className="mt-0.5"
                  data-testid={`${testId}-check-${option.value}`}
                />
                <span className="flex flex-1 flex-col gap-1">
                  <span>{readable(option.label)}</span>
                  {option.description && (
                    <span className="text-xs text-muted-foreground">
                      {readable(option.description)}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
        </fieldset>
      ) : (
        <fieldset
          className="flex flex-col gap-2"
          disabled={disabled}
          data-testid={`${testId}-select`}
        >
          <legend className="sr-only">{t("chat.choice.select")}</legend>
          {choice.options.map((option) => {
            const chosen = value === option.value;
            return (
              <button
                key={option.value}
                type="button"
                disabled={disabled}
                data-state={chosen ? "checked" : "unchecked"}
                onClick={() => {
                  if (disabled) return;
                  setValue(option.value);
                  onAnswer(choice.id, { kind: "one", value: option.value });
                }}
                className={OPTION_CLASS}
                data-testid={`${testId}-option-${option.value}`}
              >
                <span className="flex flex-1 flex-col gap-1">
                  <span>{readable(option.label)}</span>
                  {option.description && (
                    <span className="text-xs text-muted-foreground">
                      {readable(option.description)}
                    </span>
                  )}
                </span>
                {chosen && <Check aria-hidden="true" className="size-4 shrink-0" />}
              </button>
            );
          })}
        </fieldset>
      )}
      {expired && <p className="text-sm text-muted-foreground">{t("chat.decision.expired")}</p>}
      {error && <DecisionFailureNotice failure={error} />}
    </ChatCard>
  );
}
