import { Button } from "@ui/atoms/button";
import { Input } from "@ui/atoms/input";
import { Skeleton } from "@ui/atoms/skeleton";
import { applyFormat, type Edit, type Fmt, insertText, refToken } from "@ui/lib/markdown";
import { matches } from "@ui/lib/search";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { Popover, PopoverAnchor, PopoverContent } from "@ui/molecules/popover";
import {
  AtSign,
  Bold,
  Code,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  type LucideIcon,
  Quote,
} from "lucide-react";
import {
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { MarkdownDocument } from "./markdown-document";

export type MarkdownEditorMode = "write" | "split" | "preview";
export const MARKDOWN_EDITOR_MODES = ["write", "split", "preview"] as const;

const FRAME =
  "@container min-w-0 overflow-hidden rounded-lg border border-input bg-background focus-within:ring-2 focus-within:ring-ring/40";
const TOOLBAR = "flex flex-wrap items-center gap-2 border-b px-2 py-1";
const TOOL_GROUP = "flex flex-wrap items-center gap-1";
const TOOL_BUTTON =
  "inline-flex size-8 items-center justify-center rounded-control text-muted-foreground hover:bg-secondary hover:text-foreground";
const MODE_SWITCH = "m-0 ml-auto inline-flex h-8 min-w-0 rounded-control border p-0.5 text-xs";
const BODY = "grid min-w-0";
const SPLIT = "@2xl:grid-cols-2 [&>*+*]:border-t @2xl:[&>*+*]:border-t-0 @2xl:[&>*+*]:border-l";
const PANE = "min-w-0 p-4";
const FOOTER =
  "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-4 py-2 text-xs text-muted-foreground";
const SKELETON_LINES = ["w-1/2", "w-full", "w-11/12", "w-4/5", "w-full", "w-2/3"] as const;
export type MarkdownTool = Fmt | "quote";

const TOOLS: readonly (readonly [MarkdownTool, LucideIcon])[] = [
  ["heading", Heading2],
  ["bold", Bold],
  ["italic", Italic],
  ["list", List],
  ["olist", ListOrdered],
  ["quote", Quote],
  ["link", Link2],
  ["code", Code],
];

export interface MarkdownRefGroup {
  prefix: string;
  label: string;
  icon: LucideIcon;
  names: readonly string[];
}

export interface MarkdownRefs {
  groups: readonly MarkdownRefGroup[];
  search: string;
  hint: string;
}

export interface MarkdownSurfaceHandle {
  selection(): readonly [number, number];
  apply(edit: Edit): void;
  focus(): void;
}

export interface MarkdownSurfaceProps {
  handle: RefObject<MarkdownSurfaceHandle | null>;
  id: string | undefined;
  value: string;
  onChange(value: string): void;
  onAt(): void;
  onFormat(tool: MarkdownTool): void;
  label: string;
  placeholder: string;
  invalid: boolean;
  disabled: boolean;
  minHeight: number;
}

export function quoteLines(value: string, start: number, end: number): Edit {
  const from = value.lastIndexOf("\n", start - 1) + 1;
  const rawEnd = value.indexOf("\n", end);
  const to = rawEnd === -1 ? value.length : rawEnd;
  const lines = value.slice(from, to).split("\n");
  const quoted = lines.every((line) => line.startsWith("> "));
  const block = lines.map((line) => (quoted ? line.slice(2) : `> ${line}`)).join("\n");
  return {
    value: value.slice(0, from) + block + value.slice(to),
    start: from,
    end: from + block.length,
  };
}

export function formatEdit(
  value: string,
  start: number,
  end: number,
  tool: MarkdownTool,
  linkText: string,
): Edit {
  return tool === "quote"
    ? quoteLines(value, start, end)
    : applyFormat(value, start, end, tool, linkText);
}

export function insertReference(
  value: string,
  start: number,
  end: number,
  prefix: string,
  name: string,
): Edit {
  const typedAt = start === end && value.charAt(start - 1) === "@";
  const from = typedAt ? start - 1 : start;
  return insertText(value, from, end, refToken(prefix, name.replace(/\s+/g, "-")));
}

export function wordCount(value: string): number {
  return value.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

export function TextSurface({
  handle,
  id,
  value,
  onChange,
  onAt,
  onFormat,
  label,
  placeholder,
  invalid,
  disabled,
  minHeight,
}: MarkdownSurfaceProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(
    handle,
    () => ({
      selection: () => {
        const element = ref.current;
        return element
          ? [element.selectionStart, element.selectionEnd]
          : [value.length, value.length];
      },
      apply: (edit) => {
        onChange(edit.value);
        requestAnimationFrame(() => {
          const element = ref.current;
          if (!element) return;
          element.focus();
          element.setSelectionRange(edit.start, edit.end);
        });
      },
      focus: () => ref.current?.focus(),
    }),
    [onChange, value.length],
  );
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(event.metaKey || event.ctrlKey)) {
      if (event.key === "@" && !event.altKey) requestAnimationFrame(onAt);
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "b" || key === "i") {
      event.preventDefault();
      onFormat(key === "b" ? "bold" : "italic");
    }
  };
  return (
    <textarea
      id={id}
      ref={ref}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKey}
      placeholder={placeholder}
      aria-label={label}
      aria-invalid={invalid || undefined}
      disabled={disabled}
      spellCheck
      style={{ minHeight }}
      className="block h-full w-full resize-y bg-transparent p-4 font-mono text-xs leading-5 outline-none placeholder:text-muted-foreground"
    />
  );
}

export interface MarkdownEditorProps {
  id?: string | undefined;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean | undefined;
  minHeight?: number | undefined;
  refs?: MarkdownRefs | undefined;
  label?: string | undefined;
  placeholder?: string | undefined;
  disabled?: boolean | undefined;
  defaultMode?: MarkdownEditorMode | undefined;
  hint?: ReactNode;
  testId?: string | undefined;
  onSave?: (() => void) | undefined;
  saving?: boolean | undefined;
  surface?: ComponentType<MarkdownSurfaceProps> | undefined;
  renderPreview?: ((value: string) => ReactNode) | undefined;
  previewLabel?: string | undefined;
}

export function MarkdownEditor({
  id,
  value,
  onChange,
  invalid = false,
  minHeight = 240,
  refs,
  label,
  placeholder,
  disabled = false,
  defaultMode = "split",
  hint,
  testId = "markdown-editor",
  onSave,
  saving = false,
  surface: Surface = TextSurface,
  renderPreview,
  previewLabel,
}: MarkdownEditorProps) {
  const { t } = useI18n();
  const e = t.md.editor;
  const handle = useRef<MarkdownSurfaceHandle | null>(null);
  const [mode, setMode] = useState<MarkdownEditorMode>(defaultMode);
  const [pick, setPick] = useState(false);
  const [q, setQ] = useState("");
  const groups = (refs?.groups ?? []).map((group) => ({
    ...group,
    names: group.names.filter((name) => matches(q, name)),
  }));
  const found = groups.some((group) => group.names.length > 0);

  const selection = (): readonly [number, number] =>
    handle.current?.selection() ?? [value.length, value.length];
  const commit = (edit: Edit) => {
    if (handle.current) handle.current.apply(edit);
    else onChange(edit.value);
  };
  const format = (tool: MarkdownTool) => {
    if (disabled) return;
    if (mode === "preview") setMode("split");
    const [start, end] = selection();
    commit(formatEdit(value, start, end, tool, e.linkText));
  };
  const insertRef = (prefix: string, name: string) => {
    const [start, end] = selection();
    commit(insertReference(value, start, end, prefix, name));
    setPick(false);
    setQ("");
  };
  const openPicker = () => {
    if (disabled) return;
    if (mode === "preview") setMode("split");
    setPick(true);
  };

  const editing = mode !== "preview";
  const previewing = mode !== "write";
  const preview = (
    <section
      data-slot="markdown-preview"
      data-testid={`${testId}-rendered`}
      aria-label={previewLabel ?? e.modes.preview}
      className={cn(PANE, "overflow-auto text-sm")}
      style={{ minHeight }}
    >
      {value.trim() ? (
        (renderPreview?.(value) ?? <MarkdownDocument text={value} toolbar={false} toc={false} />)
      ) : (
        <p className="text-sm text-muted-foreground">{e.empty}</p>
      )}
    </section>
  );

  return (
    <div
      data-slot="markdown-editor"
      data-mode={mode}
      data-testid={testId}
      aria-invalid={invalid || undefined}
      className={cn(FRAME, invalid && "border-destructive", disabled && "opacity-50")}
    >
      <div className={TOOLBAR} data-slot="markdown-toolbar">
        <Popover
          open={pick}
          onOpenChange={(open) => {
            setPick(open);
            if (!open) setQ("");
          }}
        >
          <PopoverAnchor asChild>
            <div role="toolbar" aria-label={e.toolbar} className={TOOL_GROUP}>
              {TOOLS.map(([tool, Icon]) => (
                <button
                  key={tool}
                  type="button"
                  disabled={disabled}
                  title={
                    tool === "bold"
                      ? `${e.bold} (⌘B)`
                      : tool === "italic"
                        ? `${e.italic} (⌘I)`
                        : e[tool]
                  }
                  aria-label={e[tool]}
                  data-testid={`${testId}-${tool}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => format(tool)}
                  className={TOOL_BUTTON}
                >
                  <Icon className="size-4" aria-hidden />
                </button>
              ))}
              <button
                type="button"
                disabled={disabled}
                aria-label={e.ref}
                aria-haspopup="dialog"
                aria-expanded={pick}
                data-testid={`${testId}-reference`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={openPicker}
                className={TOOL_BUTTON}
              >
                <AtSign className="size-4" aria-hidden />
              </button>
            </div>
          </PopoverAnchor>
          <PopoverContent align="start" className="w-80 p-2" aria-label={refs?.search ?? e.ref}>
            <Input
              autoFocus
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder={refs?.search ?? e.ref}
              aria-label={refs?.search ?? e.ref}
              className="h-8"
            />
            <div className="mt-2 max-h-64 overflow-auto">
              {groups.map((group) => {
                if (!group.names.length) return null;
                const Icon = group.icon;
                return (
                  <div key={group.prefix} className="py-1">
                    <p className="px-2 py-1 text-xs font-medium text-muted-foreground">
                      {group.label}
                    </p>
                    {group.names.map((name) => (
                      <button
                        key={name}
                        type="button"
                        data-slot="button"
                        onClick={() => insertRef(group.prefix, name)}
                        className="flex w-full items-center gap-2 rounded-control px-2 py-2 text-left text-sm hover:bg-secondary focus-visible:bg-secondary"
                      >
                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{name}</span>
                        <span className="font-mono text-xs text-muted-foreground">
                          @{group.prefix}
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })}
              {!found && <p className="px-2 py-4 text-sm text-muted-foreground">{e.refNone}</p>}
            </div>
          </PopoverContent>
        </Popover>
        <fieldset aria-label={e.view} className={MODE_SWITCH}>
          {MARKDOWN_EDITOR_MODES.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={mode === option}
              data-testid={`${testId}-${option}`}
              onClick={() => setMode(option)}
              className={cn(
                "rounded-[6px] px-2 font-medium",
                mode === option
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {e.modes[option]}
            </button>
          ))}
        </fieldset>
      </div>
      <div className={cn(BODY, mode === "split" && SPLIT)}>
        {editing ? (
          <Surface
            handle={handle}
            id={id}
            value={value}
            onChange={onChange}
            onAt={openPicker}
            onFormat={format}
            label={label ?? e.label}
            placeholder={placeholder ?? e.placeholder}
            invalid={invalid}
            disabled={disabled}
            minHeight={minHeight}
          />
        ) : null}
        {previewing ? preview : null}
      </div>
      <div className={FOOTER} data-slot="markdown-footer">
        <span>{refs?.hint ?? hint ?? e.footer}</span>
        <span className="ml-auto shrink-0 tabular-nums">
          {e.words(wordCount(value))} · {e.chars(value.length)}
        </span>
        {onSave ? (
          <Button type="button" size="sm" onClick={onSave} disabled={saving || disabled}>
            {saving ? e.saving : e.save}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function MarkdownEditorSkeleton({
  minHeight = 240,
  mode = "split",
  testId,
}: {
  minHeight?: number | undefined;
  mode?: MarkdownEditorMode | undefined;
  testId?: string | undefined;
}) {
  const lines = SKELETON_LINES.map((width, index) => (
    <Skeleton key={index} className={cn("my-0.5 h-4", width)} />
  ));
  return (
    <div aria-hidden data-slot="markdown-editor-skeleton" data-testid={testId} className={FRAME}>
      <div className={TOOLBAR}>
        <div className={TOOL_GROUP}>
          {[...TOOLS, null].map((_, index) => (
            <span key={index} className={TOOL_BUTTON}>
              <Skeleton className="size-4" />
            </span>
          ))}
        </div>
        <span className={cn(MODE_SWITCH, "items-center gap-1 px-1")}>
          {MARKDOWN_EDITOR_MODES.map((option) => (
            <Skeleton key={option} className="h-4 w-10" />
          ))}
        </span>
      </div>
      <div className={cn(BODY, mode === "split" && SPLIT)}>
        {mode !== "preview" ? (
          <div className={cn(PANE, "flex flex-col")} style={{ minHeight }}>
            {lines}
          </div>
        ) : null}
        {mode !== "write" ? (
          <div className={cn(PANE, "flex flex-col")} style={{ minHeight }}>
            {lines}
          </div>
        ) : null}
      </div>
      <div className={FOOTER}>
        <Skeleton className="my-0.5 h-3 w-48" />
        <Skeleton className="my-0.5 ml-auto h-3 w-24" />
      </div>
    </div>
  );
}
