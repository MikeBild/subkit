import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { ArrowUp, AtSign, X } from "lucide-react";
import { type FormEvent, useId, useState } from "react";

export function ChatDock({
  context,
  onClearContext,
  placeholder,
  onSubmit,
  className,
}: {
  context?: string | undefined;
  onClearContext?: (() => void) | undefined;
  placeholder: string;
  onSubmit(text: string, context: string | undefined): void;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const id = useId();
  const [text, setText] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = text.trim();
    if (!value && !context) return;
    onSubmit(value, context);
    setText("");
  };
  return (
    <form
      onSubmit={submit}
      data-slot="chat-dock"
      className={cn(
        "mx-auto flex w-full max-w-3xl items-center gap-2 rounded-panel border border-input bg-background p-1.5 pl-3 shadow-lg focus-within:ring-2 focus-within:ring-ring/40",
        className,
      )}
    >
      {context ? (
        <span
          title={t.dock.context}
          className="inline-flex max-w-56 shrink-0 items-center gap-1 rounded-full bg-role-compute px-2 py-1 text-xs font-semibold text-role-compute-ink"
        >
          <AtSign aria-hidden className="size-3 shrink-0" />
          <span className="truncate">{context}</span>
          {onClearContext ? (
            <button
              type="button"
              onClick={onClearContext}
              aria-label={t.dock.removeContext}
              className="inline-flex size-4 items-center justify-center rounded-full hover:bg-background/60"
            >
              <X aria-hidden className="size-3" />
            </button>
          ) : null}
        </span>
      ) : null}
      <label htmlFor={id} className="sr-only">
        {t.dock.label}
      </label>
      <input
        id={id}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={context ? t.dock.placeholder(context) : placeholder}
        autoComplete="off"
        className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
      <button
        type="submit"
        aria-label={t.dock.send}
        disabled={!text.trim() && !context}
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-primary text-primary-foreground disabled:opacity-50"
      >
        <ArrowUp aria-hidden className="size-4" />
      </button>
    </form>
  );
}
