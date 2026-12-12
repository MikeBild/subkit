import {
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
} from "@/components/ai-elements/prompt-input";
import { useI18n } from "@/lib/i18n-context";
import type { ChatModelChoice, ChatModelSelection } from "../model/chat-models";

function ChoiceNote({ choice }: { choice: ChatModelChoice }) {
  const { t } = useI18n();
  const note = choice.failed
    ? t("chat.composer.modelFailed")
    : choice.unchecked
      ? t("chat.composer.modelUnchecked")
      : choice.standard
        ? t("chat.composer.modelStandard")
        : null;
  return note ? <span className="text-xs text-muted-foreground">{note}</span> : null;
}

export function ChatModelPicker({
  selection,
  onChange,
  disabled = false,
}: {
  selection: ChatModelSelection;
  onChange?: ((model: string) => void) | undefined;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const { current } = selection;
  if (!current) return null;
  if (!selection.pickable || !onChange)
    return (
      <span
        className="min-w-0 truncate text-xs text-muted-foreground"
        title={current.model}
        data-testid="chat-composer-model"
      >
        <span className="sr-only">{t("chat.composer.model")} </span>
        {current.name}
      </span>
    );
  return (
    <PromptInputSelect
      value={current.model}
      onValueChange={(model) => {
        if (model !== current.model) onChange(model);
      }}
      disabled={disabled}
    >
      <PromptInputSelectTrigger
        size="sm"
        className="w-auto min-w-0 gap-1 px-2 text-xs data-[size=sm]:h-8"
        aria-label={t("chat.composer.modelPick", { model: current.name })}
        title={current.model}
        data-testid="chat-composer-model"
      >
        <span className="truncate">{current.name}</span>
      </PromptInputSelectTrigger>
      <PromptInputSelectContent align="end">
        {selection.choices.map((choice) => (
          <PromptInputSelectItem
            key={choice.model}
            value={choice.model}
            disabled={choice.failed}
            title={choice.model}
            data-testid={`chat-composer-model-${choice.model}`}
          >
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="truncate">{choice.name}</span>
              <ChoiceNote choice={choice} />
            </span>
          </PromptInputSelectItem>
        ))}
      </PromptInputSelectContent>
    </PromptInputSelect>
  );
}
