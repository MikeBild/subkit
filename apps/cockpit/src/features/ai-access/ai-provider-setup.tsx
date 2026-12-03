import {
  AI_PROVIDER_PRESETS,
  type AiConnectionKind,
  type AiProviderPreset,
} from "@shared/llm-providers.ts";
import { ChevronLeft, ChevronRight, Ellipsis } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Button, Input, SectionHeading } from "@/components/cockpit/patterns";
import { AI_PROVIDER_SETUP_COPY, type AiProviderSetupCopy } from "@/lib/i18n/ai-provider-setup";
import { useI18n } from "@/lib/i18n-context";

export interface AiProviderSetupValue {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  presetId: string;
  label: string;
  connectionId?: string;
}

export interface AiProviderSetupInitial {
  presetId: string;
  model?: string | null;
  baseUrl?: string;
  apiKey?: string;
  protocol?: AiConnectionKind;
  hasSavedKey?: boolean;
  connectionId?: string;
  label?: string;
  modelReadOnly?: boolean;
}

const COMMON = ["anthropic", "openai", "gemini", "other-openai"];
const PROTOCOLS = ["openai_compatible", "anthropic_compatible", "ollama"];

function ownServer(preset: AiProviderPreset) {
  return preset.group === "custom";
}

function needsEditableUrl(preset: AiProviderPreset) {
  return ownServer(preset) || preset.group === "local" || !preset.defaultBaseUrl;
}

function needsModelChoice(initialModel: string) {
  return initialModel.length > 0;
}

function presetName(preset: AiProviderPreset, copy: AiProviderSetupCopy) {
  return ownServer(preset) ? copy.ownServer : preset.label;
}

function iconFor(preset: AiProviderPreset) {
  const aliases: Readonly<Record<string, string>> = {
    gemini: "google",
    "hugging-face": "huggingface",
    "nvidia-nim": "nvidia",
  };
  const icon = aliases[preset.id] || preset.id;
  const known = new Set([
    "openai",
    "anthropic",
    "google",
    "deepseek",
    "groq",
    "mistral",
    "openrouter",
    "cerebras",
    "huggingface",
    "xai",
    "together",
    "nvidia",
    "vercel",
    "hostinger",
  ]);
  return `${import.meta.env.BASE_URL}provider-icons/${known.has(icon) ? icon : "server"}.svg`;
}

export function AiProviderSetup({
  onSubmit,
  busy = false,
  error = null,
  submitLabel,
  allowedPresetIds,
  allowedProtocols,
  requireApiKey = false,
  modelRequired = true,
  modelChoices,
  forceModel = false,
  disabled = false,
  initial,
  initialByPreset,
}: {
  onSubmit(value: AiProviderSetupValue): Promise<void>;
  busy?: boolean;
  error?: string | null;
  submitLabel?: string;
  allowedPresetIds?: readonly string[];
  allowedProtocols?: readonly AiConnectionKind[];
  requireApiKey?: boolean;
  modelRequired?: boolean;
  modelChoices?: readonly string[];
  forceModel?: boolean;
  disabled?: boolean;
  initial?: AiProviderSetupInitial;
  initialByPreset?: Readonly<Record<string, AiProviderSetupInitial>>;
}) {
  const { locale } = useI18n();
  const copy = AI_PROVIDER_SETUP_COPY[locale];
  const [selected, setSelected] = useState<AiProviderPreset | null>(() =>
    initial ? (AI_PROVIDER_PRESETS.find((preset) => preset.id === initial.presetId) ?? null) : null,
  );
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<string | null>(null);
  const supported = useMemo(
    () =>
      AI_PROVIDER_PRESETS.filter(
        (preset) => allowedPresetIds === undefined || allowedPresetIds.includes(preset.id),
      ),
    [allowedPresetIds],
  );
  const visible = useMemo(() => {
    const custom = supported.find(ownServer);
    const available = supported.filter((preset) =>
      ownServer(preset) ? preset === custom : showAll || COMMON.includes(preset.id),
    );
    const needle = query.trim().toLowerCase();
    return needle
      ? available.filter((preset) =>
          `${presetName(preset, copy)} ${copy.groups[preset.group]} ${ownServer(preset) ? PROTOCOLS.join(" ") : preset.kind}`
            .toLowerCase()
            .includes(needle),
        )
      : available;
  }, [copy, query, showAll, supported]);
  const hasMore = supported.some((preset) => !ownServer(preset) && !COMMON.includes(preset.id));
  const choose = (preset: AiProviderPreset) => setSelected(preset);
  const returnToList = () => {
    returnFocus.current = selected?.id ?? null;
    setSelected(null);
  };
  useEffect(() => {
    if (selected || !returnFocus.current) return;
    document
      .querySelector<HTMLButtonElement>(`[data-provider-id="${returnFocus.current}"]`)
      ?.focus();
    returnFocus.current = null;
  }, [selected]);

  if (selected) {
    const selectedInitial =
      initialByPreset?.[selected.id] ?? (selected.id === initial?.presetId ? initial : undefined);
    return (
      <ProviderForm
        key={`${selected.id}/${selectedInitial?.model ?? ""}`}
        preset={selected}
        copy={copy}
        busy={busy}
        error={error}
        submitLabel={submitLabel}
        modelRequired={modelRequired}
        modelChoices={modelChoices}
        forceModel={forceModel}
        disabled={disabled}
        initialModel={selectedInitial?.model ?? ""}
        initialBaseUrl={selectedInitial?.baseUrl}
        initialApiKey={selectedInitial?.apiKey}
        initialProtocol={selectedInitial?.protocol}
        initialLabel={selectedInitial?.label}
        initialConnectionId={selectedInitial?.connectionId}
        modelReadOnly={selectedInitial?.modelReadOnly === true}
        allowedProtocols={allowedProtocols}
        requireApiKey={requireApiKey}
        hasSavedKey={selectedInitial?.hasSavedKey === true}
        onBack={returnToList}
        onSubmit={onSubmit}
      />
    );
  }
  return (
    <section className="grid gap-3" aria-labelledby="ai-provider-setup-title">
      <SectionHeading
        id="ai-provider-setup-title"
        className="text-lg leading-6 font-semibold tracking-tight"
      >
        {copy.choose}
      </SectionHeading>
      {showAll ? (
        <label htmlFor="ai-provider-search" className="relative block">
          <span className="sr-only">{copy.search}</span>
          <Input
            id="ai-provider-search"
            ref={search}
            disabled={disabled}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={copy.search}
            type="search"
            data-testid="ai-provider-search"
          />
        </label>
      ) : null}
      <ul className="overflow-hidden rounded-xl border p-1" aria-label={copy.choose}>
        {visible.map((preset) => (
          <li key={preset.id} className="border-b last:border-b-0">
            <ProviderRow
              disabled={disabled}
              id={preset.id}
              label={presetName(preset, copy)}
              icon={<img src={iconFor(preset)} alt="" className="size-5 object-contain" />}
              onClick={() => choose(preset)}
            />
          </li>
        ))}
        {!showAll && hasMore ? (
          <li>
            <ProviderRow
              label={copy.more}
              disabled={disabled}
              icon={<Ellipsis aria-hidden="true" className="size-5 text-muted-foreground" />}
              onClick={() => {
                setShowAll(true);
                requestAnimationFrame(() => search.current?.focus());
              }}
            />
          </li>
        ) : null}
      </ul>
      {showAll && visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.noMatch}</p>
      ) : null}
    </section>
  );
}

function ProviderRow({
  id,
  label,
  onClick,
  icon,
  disabled = false,
}: {
  id?: string;
  label: string;
  onClick(): void;
  icon?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      data-provider-id={id}
      data-testid={id ? `ai-provider-${id}` : "ai-provider-more"}
      onClick={onClick}
      className="flex min-h-13 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {icon ?? (
        <span
          aria-hidden="true"
          className="grid size-5 place-items-center rounded-sm border text-[9px] text-muted-foreground"
        >
          AI
        </span>
      )}
      <span className="min-w-0 flex-1">{label}</span>
      <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
    </button>
  );
}

function ProviderForm({
  preset,
  copy,
  busy,
  error,
  submitLabel,
  modelRequired,
  modelChoices,
  forceModel,
  disabled,
  initialModel,
  initialBaseUrl,
  initialApiKey,
  initialProtocol,
  initialLabel,
  initialConnectionId,
  modelReadOnly,
  allowedProtocols,
  requireApiKey,
  hasSavedKey,
  onBack,
  onSubmit,
}: {
  preset: AiProviderPreset;
  copy: AiProviderSetupCopy;
  busy: boolean;
  error: string | null;
  submitLabel?: string;
  modelRequired: boolean;
  modelChoices?: readonly string[];
  forceModel: boolean;
  disabled: boolean;
  initialModel: string;
  initialBaseUrl?: string;
  initialApiKey?: string;
  initialProtocol?: AiConnectionKind;
  initialLabel?: string;
  initialConnectionId?: string;
  modelReadOnly: boolean;
  allowedProtocols?: readonly AiConnectionKind[];
  requireApiKey: boolean;
  hasSavedKey: boolean;
  onBack(): void;
  onSubmit(value: AiProviderSetupValue): Promise<void>;
}) {
  const [protocol, setProtocol] = useState<AiConnectionKind>(initialProtocol ?? preset.kind);
  const [model, setModel] = useState(initialModel);
  const [manualModel, setManualModel] = useState(false);
  const title = initialLabel ?? presetName(preset, copy);
  const custom = ownServer(preset);
  const protocols = allowedProtocols ?? PROTOCOLS;
  const editableUrl = needsEditableUrl(preset);
  const showModel = forceModel || manualModel || needsModelChoice(initialModel);
  useEffect(() => {
    if (modelChoices?.length) setModel("");
  }, [modelChoices]);
  const help =
    preset.group === "local"
      ? copy.localHelp
      : custom || preset.group === "gateway"
        ? copy.gatewayHelp
        : copy.keyHelp;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await onSubmit({
      provider: protocol,
      presetId: custom
        ? (AI_PROVIDER_PRESETS.find((item) => ownServer(item) && item.kind === protocol)?.id ??
          preset.id)
        : preset.id,
      baseUrl: String(form.get("baseUrl") ?? ""),
      model,
      apiKey: String(form.get("apiKey") ?? ""),
      label: title,
      ...(initialConnectionId ? { connectionId: initialConnectionId } : {}),
    });
  }
  return (
    <form className="grid gap-4" onSubmit={submit} aria-labelledby="ai-provider-details-title">
      <button
        type="button"
        data-testid="ai-provider-back"
        disabled={disabled || busy}
        onClick={onBack}
        className="-ml-2 inline-flex w-fit items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        {copy.back}
      </button>
      <SectionHeading
        id="ai-provider-details-title"
        className="text-lg leading-6 font-semibold tracking-tight"
      >
        {title}
      </SectionHeading>
      <fieldset disabled={disabled || busy} className="contents">
        {custom ? (
          <label htmlFor="ai-provider-protocol" className="grid gap-1.5 text-sm font-medium">
            {copy.protocol}
            <select
              id="ai-provider-protocol"
              value={protocol}
              onChange={(event) => setProtocol(event.target.value as AiConnectionKind)}
              className="h-10 rounded-md border bg-background px-3 text-sm"
            >
              {protocols.includes("openai_compatible") ? (
                <option value="openai_compatible">{copy.protocolOpenai}</option>
              ) : null}
              {protocols.includes("anthropic_compatible") ? (
                <option value="anthropic_compatible">{copy.protocolAnthropic}</option>
              ) : null}
              {protocols.includes("ollama") ? (
                <option value="ollama">{copy.protocolOllama}</option>
              ) : null}
            </select>
          </label>
        ) : null}
        {editableUrl ? (
          <label htmlFor="ai-provider-base-url" className="grid gap-1.5 text-sm font-medium">
            {copy.baseUrl}
            <Input
              id="ai-provider-base-url"
              data-testid="ai-provider-base-url"
              name="baseUrl"
              type="url"
              required
              defaultValue={initialBaseUrl ?? preset.defaultBaseUrl ?? ""}
              placeholder={copy.baseUrlPlaceholder}
            />
          </label>
        ) : (
          <input name="baseUrl" type="hidden" value={preset.defaultBaseUrl ?? ""} readOnly />
        )}
        {showModel && modelReadOnly ? (
          <label htmlFor="ai-provider-model" className="grid gap-1.5 text-sm font-medium">
            {copy.model}
            <Input
              id="ai-provider-model"
              data-testid="ai-provider-model"
              name="model"
              value={model}
              readOnly
            />
          </label>
        ) : showModel ? (
          <label htmlFor="ai-provider-model" className="grid gap-1.5 text-sm font-medium">
            {copy.model}
            {modelRequired ? null : (
              <span className="font-normal text-muted-foreground"> ({copy.optional})</span>
            )}
            {modelChoices?.length ? (
              <select
                id="ai-provider-model"
                data-testid="ai-provider-model"
                name="model"
                required={modelRequired}
                value={model}
                onChange={(event) => setModel(event.target.value)}
                className="h-10 rounded-md border bg-background px-3 text-sm"
              >
                <option value="">{copy.modelPlaceholder}</option>
                {modelChoices.map((choice) => (
                  <option key={choice} value={choice}>
                    {choice}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id="ai-provider-model"
                data-testid="ai-provider-model"
                name="model"
                required={modelRequired}
                value={model}
                onChange={(event) => setModel(event.target.value)}
                placeholder={copy.modelPlaceholder}
              />
            )}
          </label>
        ) : (
          <input name="model" type="hidden" value="" readOnly />
        )}
        {!showModel && preset.group !== "direct" ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">{copy.advanced}</summary>
            <button
              type="button"
              data-testid="ai-provider-set-model"
              className="mt-2 text-sm font-medium underline underline-offset-4"
              onClick={() => setManualModel(true)}
            >
              {copy.setModel}
            </button>
          </details>
        ) : null}
        <label htmlFor="ai-provider-api-key" className="grid gap-1.5 text-sm font-medium">
          {copy.key}
          {(requireApiKey || preset.requiresKey === true) && !hasSavedKey ? null : (
            <span className="font-normal text-muted-foreground"> ({copy.optional})</span>
          )}
          <Input
            id="ai-provider-api-key"
            data-testid="ai-provider-api-key"
            name="apiKey"
            type="password"
            autoComplete="off"
            required={(requireApiKey || preset.requiresKey === true) && !hasSavedKey}
            defaultValue={initialApiKey}
          />
        </label>
      </fieldset>
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer text-foreground">{copy.help}</summary>
        <p className="mt-2 leading-5">{help}</p>
        {preset.keyHelpUrl ? (
          <a
            className="mt-2 block w-fit underline underline-offset-4"
            data-testid="ai-provider-help"
            href={preset.keyHelpUrl}
            target="_blank"
            rel="noreferrer"
          >
            {preset.label}
          </a>
        ) : null}
      </details>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end border-t pt-4">
        <Button data-testid="ai-provider-submit" type="submit" disabled={disabled} pending={busy}>
          {submitLabel ?? copy.submit}
        </Button>
      </div>
    </form>
  );
}
