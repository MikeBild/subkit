import { fitPlaceholder, type PlaceholderSubject, placeholderChars } from "@ui/lib/fit-placeholder";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { ArrowUp, AtSign, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";

export function ChatDock({
  context,
  onClearContext,
  placeholder,
  shortPlaceholder,
  subject,
  onSubmit,
  className,
}: {
  context?: string | undefined;
  onClearContext?: (() => void) | undefined;
  placeholder: string;
  shortPlaceholder?: string | undefined;
  subject?: PlaceholderSubject | undefined;
  onSubmit(text: string, context: string | undefined): void;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const id = useId();
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [chars, setChars] = useState<number | null>(null);
  useEffect(() => {
    const input = inputRef.current;
    if (!input || typeof ResizeObserver === "undefined") return;
    const measure = () => setChars(placeholderChars(input.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(input);
    return () => observer.disconnect();
  }, []);
  const shown = fitPlaceholder({
    subject: context ? { name: context, text: t.dock.placeholder } : (subject ?? null),
    fallbacks: context
      ? [t.dock.placeholderShort, t.dock.placeholderTiny]
      : [placeholder, ...(shortPlaceholder ? [shortPlaceholder] : [])],
    chars,
  });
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
        "flex w-full items-center gap-2 rounded-panel border border-input bg-background p-1.5 pl-3 shadow-sm focus-within:ring-2 focus-within:ring-ring/40",
        className,
      )}
    >
      {context ? (
        <span
          title={t.dock.context}
          className="inline-flex max-w-[45%] min-w-0 shrink items-center gap-1 rounded-full sm:max-w-56 bg-role-compute px-2 py-1 text-xs font-semibold text-role-compute-ink"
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
        ref={inputRef}
        placeholder={shown}
        autoComplete="off"
        className="h-10 min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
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
