import { Checkbox } from "@ui/atoms/checkbox";
import { RadioCard, RadioGroup } from "@ui/atoms/radio-group";
import { ErrorNotice } from "@ui/molecules/error-notice";
import { Check } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button, ChatCard, Spinner } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { hideTechnicalIdentifiers } from "@/lib/presentation";
import { useNow } from "@/lib/use-now";
import { type ChatChoice, type ChoiceAnswer, canSendMany } from "../model/choice";

export function ChatChoiceCard({
  choice,
  busy,
  locked = false,
  error,
  onAnswer,
  testId,
}: {
  choice: ChatChoice;
  busy: boolean;
  locked?: boolean;
  error: boolean;
  onAnswer: (id: string, answer: ChoiceAnswer) => void;
  testId: string;
}) {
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
  const selected = choice.options.find((option) => option.value === value);
  const readable = (text: string) =>
    hideTechnicalIdentifiers(text, t("tool.referenceHiddenInline"));
  const disabled = busy || expired || locked;
  const ready = choice.multiple ? canSendMany(choice, picked.length) : Boolean(selected);
  const answer: ChoiceAnswer = choice.multiple
    ? {
        kind: "many",
        values: choice.options.flatMap((o) => (picked.includes(o.value) ? [o.value] : [])),
      }
    : { kind: "one", value };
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
          <Button
            disabled={disabled || !ready}
            onClick={() => onAnswer(choice.id, answer)}
            data-testid={`${testId}-submit`}
          >
            {busy && <Spinner aria-hidden="true" aria-label={undefined} />}
            {t(busy ? "chat.decision.processing" : "chat.choice.submit")}
          </Button>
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
        <RadioGroup
          value={value}
          onValueChange={setValue}
          disabled={disabled}
          aria-label={t("chat.choice.select")}
          className="flex flex-col gap-2"
          data-testid={`${testId}-select`}
        >
          {choice.options.map((option) => (
            <RadioCard
              key={option.value}
              value={option.value}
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
              {value === option.value && <Check aria-hidden="true" className="size-4 shrink-0" />}
            </RadioCard>
          ))}
        </RadioGroup>
      )}
      {expired && <p className="text-sm text-muted-foreground">{t("chat.decision.expired")}</p>}
      {error && (
        <ErrorNotice
          kind="unknown"
          technical={false}
          title={t("chat.decision.failed")}
          body={t("chat.decision.failedBody")}
        />
      )}
    </ChatCard>
  );
}
