import { Button as UiButton } from "@ui/atoms/button";
import { Input } from "@ui/atoms/input";
import { Textarea } from "@ui/atoms/textarea";
import { cn } from "@ui/lib/utils";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Calendar,
  Check,
  Circle,
  Download,
  Edit,
  Eye,
  Folder,
  HelpCircle,
  Home,
  Info,
  Lock,
  type LucideIcon,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Star,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";
import {
  AudioPlayer,
  Button,
  Card,
  CheckBox,
  ChoicePicker,
  Column,
  DateTimeInput,
  Divider,
  Icon,
  Image,
  List,
  Modal,
  Row,
  Slider,
  Tabs,
  Text,
  TextField,
  Video,
} from "../catalog/basic.ts";
import { toDisplayString } from "../protocol/functions.ts";
import { getAt, resolveScopedPath } from "../protocol/json-pointer.ts";
import type { ChildList } from "../protocol/schema.ts";
import {
  boundPointer,
  type Scope,
  useChecks,
  useFlag,
  useLabels,
  useSurface,
  useText,
  useValue,
} from "./context.tsx";
import { entry, type RegistryEntry } from "./registry.tsx";

const ICONS: Partial<Record<string, LucideIcon>> = {
  add: Plus,
  arrowBack: ArrowLeft,
  arrowForward: ArrowRight,
  calendarToday: Calendar,
  check: Check,
  close: X,
  delete: Trash2,
  download: Download,
  edit: Edit,
  error: AlertTriangle,
  folder: Folder,
  help: HelpCircle,
  home: Home,
  info: Info,
  lock: Lock,
  mail: Mail,
  notifications: Bell,
  person: User,
  refresh: RefreshCw,
  search: Search,
  send: Send,
  settings: Settings,
  star: Star,
  upload: Upload,
  visibility: Eye,
  warning: AlertTriangle,
};

const JUSTIFY: Record<string, string> = {
  center: "justify-center",
  end: "justify-end",
  spaceAround: "justify-around",
  spaceBetween: "justify-between",
  spaceEvenly: "justify-evenly",
  start: "justify-start",
  stretch: "justify-stretch",
};
const ALIGN: Record<string, string> = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
};

export function Children({
  list,
  scope,
  items: asItems = false,
}: {
  list: ChildList;
  scope: Scope;
  items?: boolean;
}): ReactNode {
  const runtime = useSurface();
  const Slot = asItems ? ListItem : Fragment;
  if (Array.isArray(list))
    return list.map((id) => <Slot key={id}>{runtime.renderChild(id, scope)}</Slot>);
  const tokens = resolveScopedPath(list.path, scope.tokens);
  const items = tokens ? getAt(runtime.surface.dataModel, tokens) : undefined;
  if (!tokens || !Array.isArray(items)) return null;
  return items.map((_, index) => (
    <Slot key={`${list.componentId}-${String(index)}`}>
      {runtime.renderChild(list.componentId, { tokens: [...tokens, String(index)], index })}
    </Slot>
  ));
}

function Fragment({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

function ListItem({ children }: { children: ReactNode }) {
  return <li>{children}</li>;
}

function FieldErrors({ id, messages }: { id: string; messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <p id={id} className="text-xs text-destructive-ink" role="alert">
      {messages.join(" · ")}
    </p>
  );
}

function useFieldErrors(node: Parameters<typeof useChecks>[0], scope: Scope, touched: boolean) {
  const labels = useLabels();
  const failures = useChecks(node, scope);
  return touched ? failures.map((failure) => failure.message ?? labels.validation.invalid) : [];
}

const TextView = entry(Text, ({ node, scope }) => {
  const text = useText(node.text, scope);
  return (
    <p
      className={cn(
        "whitespace-pre-line",
        node.variant === "caption" ? "text-xs text-muted-foreground" : "text-sm",
      )}
    >
      {text}
    </p>
  );
});

const ImageView = entry(Image, ({ node, scope }) => {
  const url = useText(node.url, scope);
  const alt = useText(node.description ?? "", scope);
  if (!/^https?:\/\//.test(url)) return null;
  return <img src={url} alt={alt} className="max-w-full rounded-md object-cover" />;
});

const IconView = entry(Icon, ({ node, scope }) => {
  const name = useValue(node.name, scope);
  const Glyph = (typeof name === "string" && ICONS[name]) || Circle;
  return <Glyph aria-hidden className="size-4" />;
});

const VideoView = entry(Video, ({ node, scope }) => {
  const url = useText(node.url, scope);
  return /^https?:\/\//.test(url) ? (
    <video src={url} controls className="max-w-full rounded-md">
      <track kind="captions" />
    </video>
  ) : null;
});

const AudioView = entry(AudioPlayer, ({ node, scope }) => {
  const url = useText(node.url, scope);
  const label = useText(node.description ?? "", scope);
  return /^https?:\/\//.test(url) ? (
    <audio src={url} controls aria-label={label}>
      <track kind="captions" />
    </audio>
  ) : null;
});

const RowView = entry(Row, ({ node, scope }) => (
  <div
    className={cn(
      "flex flex-wrap gap-2",
      JUSTIFY[node.justify ?? "start"],
      ALIGN[node.align ?? "center"],
    )}
  >
    <Children list={node.children} scope={scope} />
  </div>
));

const ColumnView = entry(Column, ({ node, scope }) => (
  <div
    className={cn(
      "flex flex-col gap-3",
      JUSTIFY[node.justify ?? "start"],
      ALIGN[node.align ?? "stretch"],
    )}
  >
    <Children list={node.children} scope={scope} />
  </div>
));

const ListView = entry(List, ({ node, scope }) => (
  <ul
    className={cn(
      "flex list-none gap-2 p-0",
      node.direction === "horizontal" ? "flex-row overflow-x-auto" : "flex-col",
    )}
  >
    <Children list={node.children} scope={scope} items />
  </ul>
));

const CardView = entry(Card, ({ node, scope }) => {
  const runtime = useSurface();
  return (
    <div className="rounded-xl border bg-card p-4 text-card-foreground shadow-sm">
      {runtime.renderChild(node.child, scope)}
    </div>
  );
});

const TabsView = entry(Tabs, ({ node, scope }) => {
  const runtime = useSurface();
  const [active, setActive] = useState(0);
  const base = useId();
  const current = node.tabs[active] ?? node.tabs[0];
  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" className="flex gap-1 border-b">
        {node.tabs.map((tab, index) => (
          <TabButton
            key={tab.child}
            id={`${base}-tab-${index}`}
            panel={`${base}-panel`}
            title={tab.title}
            scope={scope}
            selected={index === active}
            onSelect={() => setActive(index)}
          />
        ))}
      </div>
      <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${active}`}>
        {current ? runtime.renderChild(current.child, scope) : null}
      </div>
    </div>
  );
});

function TabButton(props: {
  id: string;
  panel: string;
  title: unknown;
  scope: Scope;
  selected: boolean;
  onSelect: () => void;
}) {
  const title = useText(props.title, props.scope);
  return (
    <button
      type="button"
      role="tab"
      id={props.id}
      aria-controls={props.panel}
      aria-selected={props.selected}
      tabIndex={props.selected ? 0 : -1}
      onClick={props.onSelect}
      className={cn(
        "-mb-px border-b-2 px-3 py-2 text-sm",
        props.selected ? "border-primary font-medium" : "border-transparent text-muted-foreground",
      )}
    >
      {title}
    </button>
  );
}

const ModalView = entry(Modal, ({ node, scope }) => {
  const runtime = useSurface();
  const dialog = useRef<HTMLDialogElement>(null);
  const labels = useLabels();
  return (
    <>
      <span onClickCapture={() => dialog.current?.showModal()}>
        {runtime.renderChild(node.trigger, scope)}
      </span>
      <dialog
        ref={dialog}
        className="rounded-xl border bg-background p-4 text-foreground backdrop:bg-black/40"
      >
        {runtime.renderChild(node.content, scope)}
        <form method="dialog" className="mt-3 flex justify-end">
          <UiButton type="submit" variant="ghost" size="sm">
            {labels.actions.not_now}
          </UiButton>
        </form>
      </dialog>
    </>
  );
});

const DividerView = entry(Divider, ({ node }) => (
  <hr className={cn("border-border", node.axis === "vertical" && "h-full w-px border-l")} />
));

const ButtonView = entry(Button, ({ node, scope }) => {
  const runtime = useSurface();
  const failures = useChecks(node, scope);
  const variant =
    node.variant === "primary" ? "default" : node.variant === "borderless" ? "ghost" : "outline";
  return (
    <UiButton
      type="button"
      variant={variant}
      disabled={runtime.closed || failures.length > 0}
      title={failures[0]?.message}
      onClick={() => runtime.fire(node, scope, node.action)}
    >
      {runtime.renderChild(node.child, scope)}
    </UiButton>
  );
});

const TextFieldView = entry(TextField, ({ node, scope }) => {
  const runtime = useSurface();
  const id = useId();
  const [touched, setTouched] = useState(false);
  const label = useText(node.label, scope);
  const placeholder = useText(node.placeholder ?? "", scope);
  const value = useText(node.value, scope);
  const pointer = boundPointer(node.value, scope);
  const errors = useFieldErrors(node, scope, touched || value !== "");
  const shared = {
    id,
    value,
    placeholder: placeholder || undefined,
    readOnly: pointer === null,
    "aria-invalid": errors.length > 0,
    "aria-describedby": errors.length > 0 ? `${id}-error` : undefined,
    onBlur: () => setTouched(true),
  };
  const write = (next: string) => {
    if (pointer !== null)
      runtime.write(
        pointer,
        node.variant === "number" && next !== "" && Number.isFinite(Number(next))
          ? Number(next)
          : next,
      );
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {node.variant === "longText" ? (
        <Textarea {...shared} onChange={(event) => write(event.target.value)} />
      ) : (
        <Input
          {...shared}
          type={
            node.variant === "obscured" ? "password" : node.variant === "number" ? "number" : "text"
          }
          onChange={(event) => write(event.target.value)}
        />
      )}
      <FieldErrors id={`${id}-error`} messages={errors} />
    </div>
  );
});

const CheckBoxView = entry(CheckBox, ({ node, scope }) => {
  const runtime = useSurface();
  const id = useId();
  const label = useText(node.label, scope);
  const checked = useFlag(node.value, scope);
  const pointer = boundPointer(node.value, scope);
  const errors = useFieldErrors(node, scope, true);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="flex items-center gap-2 text-sm">
        <input
          id={id}
          type="checkbox"
          className="size-4 accent-primary"
          checked={checked}
          readOnly={pointer === null}
          aria-describedby={errors.length > 0 ? `${id}-error` : undefined}
          onChange={(event) => pointer !== null && runtime.write(pointer, event.target.checked)}
        />
        {label}
      </label>
      <FieldErrors id={`${id}-error`} messages={errors} />
    </div>
  );
});

function OptionLabel({ label, scope }: { label: unknown; scope: Scope }) {
  return <>{useText(label, scope)}</>;
}

const ChoicePickerView = entry(ChoicePicker, ({ node, scope }) => {
  const runtime = useSurface();
  const id = useId();
  const [filter, setFilter] = useState("");
  const [touched, setTouched] = useState(false);
  const label = useText(node.label ?? "", scope);
  const raw = useValue(node.value, scope);
  const selected = Array.isArray(raw) ? raw.map((item) => toDisplayString(item)) : [];
  const pointer = boundPointer(node.value, scope);
  const multiple = node.variant === "multipleSelection";
  const errors = useFieldErrors(node, scope, touched);
  const chips = node.displayStyle === "chips";
  const toggle = (value: string, on: boolean) => {
    setTouched(true);
    if (pointer === null) return;
    const next = multiple
      ? on
        ? [...selected, value]
        : selected.filter((item) => item !== value)
      : [value];
    runtime.write(pointer, next);
  };
  const needle = filter.toLowerCase();
  const visible = node.options.filter(
    (option) =>
      needle === "" ||
      option.value.toLowerCase().includes(needle) ||
      (typeof option.label === "string" && option.label.toLowerCase().includes(needle)),
  );
  return (
    <fieldset
      className="flex flex-col gap-2"
      aria-describedby={errors.length > 0 ? `${id}-error` : undefined}
    >
      {label ? <legend className="mb-1 text-sm font-medium">{label}</legend> : null}
      {node.filterable ? (
        <Input
          aria-label={label}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      ) : null}
      <div className={cn("flex gap-2", chips ? "flex-wrap" : "flex-col")}>
        {visible.map((option) => {
          const on = selected.includes(option.value);
          return (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer items-center gap-2 text-sm",
                chips &&
                  "rounded-full border px-3 py-1 has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:ring-2",
              )}
            >
              <input
                type={multiple ? "checkbox" : "radio"}
                name={id}
                value={option.value}
                checked={on}
                className={cn("accent-primary", chips && "sr-only")}
                onChange={(event) => toggle(option.value, event.target.checked)}
              />
              <OptionLabel label={option.label} scope={scope} />
            </label>
          );
        })}
      </div>
      <FieldErrors id={`${id}-error`} messages={errors} />
    </fieldset>
  );
});

const SliderView = entry(Slider, ({ node, scope }) => {
  const runtime = useSurface();
  const id = useId();
  const label = useText(node.label ?? "", scope);
  const value = Number(useValue(node.value, scope) ?? node.min ?? 0);
  const pointer = boundPointer(node.value, scope);
  const min = node.min ?? 0;
  const step = node.steps ? (node.max - min) / node.steps : "any";
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="flex justify-between text-sm font-medium">
        <span>{label}</span>
        <output htmlFor={id}>{value}</output>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={node.max}
        step={step}
        value={value}
        className="accent-primary"
        onChange={(event) => pointer !== null && runtime.write(pointer, Number(event.target.value))}
      />
    </div>
  );
});

const DateTimeView = entry(DateTimeInput, ({ node, scope }) => {
  const runtime = useSurface();
  const id = useId();
  const [touched, setTouched] = useState(false);
  const label = useText(node.label ?? "", scope);
  const value = useText(node.value, scope);
  const pointer = boundPointer(node.value, scope);
  const type =
    node.enableDate && node.enableTime ? "datetime-local" : node.enableTime ? "time" : "date";
  const errors = useFieldErrors(node, scope, touched || value !== "");
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input
        id={id}
        type={type}
        value={value}
        aria-invalid={errors.length > 0}
        aria-describedby={errors.length > 0 ? `${id}-error` : undefined}
        onBlur={() => setTouched(true)}
        onChange={(event) => pointer !== null && runtime.write(pointer, event.target.value)}
      />
      <FieldErrors id={`${id}-error`} messages={errors} />
    </div>
  );
});

export const BASIC_REGISTRY: readonly RegistryEntry[] = [
  TextView,
  ImageView,
  IconView,
  VideoView,
  AudioView,
  RowView,
  ColumnView,
  ListView,
  CardView,
  TabsView,
  ModalView,
  DividerView,
  ButtonView,
  TextFieldView,
  CheckBoxView,
  ChoicePickerView,
  SliderView,
  DateTimeView,
];
