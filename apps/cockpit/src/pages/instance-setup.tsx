import type { AiConnectionKind } from "@shared/llm-providers.ts";
import { type FormEvent, type MouseEvent, useEffect, useId, useState } from "react";
import { ApiError } from "@/api/transport";
import {
  Button,
  DataState,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  SectionHeading,
  StandalonePage,
  WizardProgress,
} from "@/components/cockpit/patterns";
import { AiProviderSetup, type AiProviderSetupValue } from "@/features/ai-access";
import { useInstanceSetupComplete, useInstanceSetupStatus } from "@/features/setup";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

function downloadMasterKey(value: string): void {
  const blob = new Blob([`${value}\n`], { type: "text/plain;charset=utf-8" });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = "master.key";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

function setupToken(): string {
  return new URLSearchParams(window.location.hash.slice(1)).get("token")?.trim() ?? "";
}

function passwordError(password: string, confirmation: string): TranslationKey | null {
  if (password.length < 12) return "instanceSetup.password.short";
  if (password.length > 1024) return "instanceSetup.password.long";
  if (!/\S/.test(password)) return "instanceSetup.password.whitespace";
  if (password !== confirmation) return "instanceSetup.password.mismatch";
  return null;
}

function setupError(error: unknown, t: (key: TranslationKey) => string): string {
  if (!(error instanceof ApiError)) return t("instanceSetup.error.unreachable");
  switch (error.code) {
    case "invalid_password":
      return t("instanceSetup.error.password");
    case "llm_unreachable":
    case "key_rejected":
      return t("instanceSetup.error.key");
    case "invalid_token":
    case "token_expired":
      return t("instanceSetup.error.expired");
    case "gone":
      return t("instanceSetup.error.complete");
    case "in_progress":
      return t("instanceSetup.error.progress");
    default:
      return error.message;
  }
}

function modelSelection(error: unknown) {
  if (!(error instanceof ApiError) || error.code !== "model_selection_required") return null;
  const models = Array.isArray(error.details?.models)
    ? error.details.models.filter((model): model is string => typeof model === "string")
    : [];
  return { models, manual: error.details?.manual_model === true };
}

export function InstanceSetupPage() {
  const { t, locale } = useI18n();
  const id = useId();
  const [token] = useState(setupToken);
  const [step, setStep] = useState(0);
  const [tenantName, setTenantName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [aiAccess, setAiAccess] = useState<AiProviderSetupValue | null>(null);
  const [modelChoices, setModelChoices] = useState<readonly string[] | undefined>();
  const [manualModel, setManualModel] = useState(false);
  const [providerError, setProviderError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [exportMasterKey, setExportMasterKey] = useState(false);
  const [checked, setChecked] = useState(false);
  const headerControls = (
    <span className="text-xs text-muted-foreground">
      {locale.toUpperCase()}&nbsp;&nbsp;{t("settings.tab.system")}
    </span>
  );
  const setupBrandIcon = <span className="text-[15px] leading-none">⌁</span>;

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const status = useInstanceSetupStatus();
  const complete = useInstanceSetupComplete({
    token,
    tenantName,
    adminEmail,
    aiAccess,
    password,
    exportMasterKey,
    onSuccess: ({ redirect_to, master_key_backup }) => {
      if (master_key_backup) downloadMasterKey(master_key_backup);
      window.location.assign(redirect_to);
    },
  });

  useEffect(() => {
    const selection = modelSelection(complete.error);
    if (!selection) return;
    setModelChoices(selection.models);
    setManualModel(selection.manual);
    setProviderError(complete.error instanceof Error ? complete.error.message : null);
    setStep(1);
    complete.reset();
  }, [complete.error, complete.reset]);
  useEffect(() => {
    if (
      !(complete.error instanceof ApiError) ||
      !["key_rejected", "llm_unreachable"].includes(complete.error.code ?? "")
    )
      return;
    setProviderError(complete.error.message);
    setStep(1);
    complete.reset();
  }, [complete.error, complete.reset]);

  const workspaceError = !tenantName.trim()
    ? t("instanceSetup.workspace.nameError")
    : !/^\S+@\S+\.\S+$/.test(adminEmail.trim())
      ? t("instanceSetup.workspace.emailError")
      : null;
  const accessError = aiAccess ? null : t("instanceSetup.ai.keyError");
  const localPasswordErrorKey = passwordError(password, confirmation);
  const passwordInvalid = checked && localPasswordErrorKey ? t(localPasswordErrorKey) : null;

  function next(event: MouseEvent<HTMLButtonElement>): void {
    event.preventDefault();
    event.stopPropagation();
    setChecked(true);
    if (step === 0 && !workspaceError) {
      setChecked(false);
      setStep(1);
    }
    if (step === 1 && !accessError) {
      setChecked(false);
      setStep(2);
    }
  }

  function submit(event?: FormEvent): void {
    event?.preventDefault();
    if (step !== 2) return;
    setChecked(true);
    if (token && !workspaceError && !accessError && !localPasswordErrorKey) complete.mutate();
  }

  if (status.isPending)
    return (
      <StandalonePage
        title={t("instanceSetup.title")}
        lead={t("instanceSetup.loading")}
        testId="instance-setup-loading"
        busy
        headerControls={headerControls}
        brandIcon={setupBrandIcon}
        compactHeading
      >
        <DataState state="loading" />
      </StandalonePage>
    );
  if (status.isError)
    return (
      <StandalonePage
        title={t("instanceSetup.title")}
        testId="instance-setup-unavailable"
        headerControls={headerControls}
        brandIcon={setupBrandIcon}
        compactHeading
      >
        <DataState
          state="error"
          line={t("instanceSetup.statusFailed")}
          onRetry={() => void status.refetch()}
        />
      </StandalonePage>
    );
  if (!status.data?.pending)
    return (
      <StandalonePage
        title={t("instanceSetup.complete.title")}
        lead={t("instanceSetup.complete.body")}
        testId="instance-setup-complete"
        headerControls={headerControls}
        brandIcon={setupBrandIcon}
        compactHeading
      />
    );
  if (!token || status.data?.token_expired)
    return (
      <StandalonePage
        title={t("instanceSetup.expired.title")}
        lead={t("instanceSetup.expired.body")}
        testId="instance-setup-expired"
        headerControls={headerControls}
        brandIcon={setupBrandIcon}
        compactHeading
      />
    );

  return (
    <StandalonePage
      title={t("instanceSetup.title")}
      lead={t("instanceSetup.lead")}
      testId="instance-setup"
      headerControls={headerControls}
      brandIcon={setupBrandIcon}
      compactHeading
    >
      <WizardProgress
        steps={[
          t("instanceSetup.step.workspace"),
          t("instanceSetup.step.ai"),
          t("instanceSetup.step.signin"),
        ]}
        current={step}
        testId="instance-setup-progress"
        completedTone="muted"
        compactMobile
      />
      <div className="flex flex-col gap-5" data-testid="instance-setup-form">
        {step === 0 ? (
          <section className="grid gap-5" aria-labelledby={`${id}-workspace`}>
            <SectionHeading id={`${id}-workspace`} className="text-sm leading-4 font-medium">
              {t("instanceSetup.step.workspace")}
            </SectionHeading>
            <Field
              className="gap-1.5"
              data-invalid={checked && !tenantName.trim() ? true : undefined}
            >
              <FieldLabel htmlFor={`${id}-tenant`}>{t("instanceSetup.workspace.name")}</FieldLabel>
              <Input
                id={`${id}-tenant`}
                value={tenantName}
                maxLength={120}
                autoComplete="organization"
                placeholder={t("instanceSetup.workspace.namePlaceholder")}
                onChange={(event) => setTenantName(event.target.value)}
                aria-invalid={(checked && !tenantName.trim()) || undefined}
                data-testid="instance-setup-tenant"
              />
              {checked && !tenantName.trim() ? (
                <FieldError>{t("instanceSetup.workspace.nameError")}</FieldError>
              ) : (
                <FieldDescription className="text-[13px] leading-[18px]">
                  {t("instanceSetup.workspace.nameHelp")}
                </FieldDescription>
              )}
            </Field>
            <Field
              className="gap-1.5"
              data-invalid={checked && !/^\S+@\S+\.\S+$/.test(adminEmail.trim()) ? true : undefined}
            >
              <FieldLabel htmlFor={`${id}-email`}>{t("instanceSetup.workspace.email")}</FieldLabel>
              <Input
                id={`${id}-email`}
                type="email"
                value={adminEmail}
                maxLength={254}
                autoComplete="email"
                inputMode="email"
                placeholder={t("instanceSetup.workspace.emailPlaceholder")}
                onChange={(event) => setAdminEmail(event.target.value)}
                aria-invalid={(checked && !/^\S+@\S+\.\S+$/.test(adminEmail.trim())) || undefined}
                data-testid="instance-setup-email"
              />
              {checked && !/^\S+@\S+\.\S+$/.test(adminEmail.trim()) ? (
                <FieldError>{t("instanceSetup.workspace.emailError")}</FieldError>
              ) : (
                <FieldDescription className="text-[13px] leading-[18px]">
                  {t("instanceSetup.workspace.emailHelp")}
                </FieldDescription>
              )}
            </Field>
          </section>
        ) : null}
        {step === 1 ? (
          <section className="grid gap-5" aria-label={t("instanceSetup.step.ai")}>
            <AiProviderSetup
              busy={false}
              error={providerError}
              initial={
                aiAccess
                  ? {
                      presetId: aiAccess.presetId,
                      model: aiAccess.model,
                      baseUrl: aiAccess.baseUrl,
                      apiKey: aiAccess.apiKey,
                      protocol: aiAccess.provider as AiConnectionKind,
                    }
                  : undefined
              }
              modelChoices={modelChoices}
              forceModel={manualModel || modelChoices?.length !== undefined}
              submitLabel={t("instanceSetup.next")}
              onSubmit={async (value) => {
                setAiAccess(value);
                setProviderError(null);
                setChecked(false);
                setStep(2);
              }}
            />
          </section>
        ) : null}
        {step === 2 ? (
          <section className="grid gap-5" aria-labelledby={`${id}-password`}>
            <SectionHeading id={`${id}-password`} className="text-sm leading-4 font-medium">
              {t("instanceSetup.password.title")}
            </SectionHeading>
            <p className="text-sm text-muted-foreground">{t("instanceSetup.password.intro")}</p>
            <Field className="gap-1.5" data-invalid={passwordInvalid ? true : undefined}>
              <FieldLabel htmlFor={`${id}-new-password`}>
                {t("instanceSetup.password.label")}
              </FieldLabel>
              <Input
                id={`${id}-new-password`}
                type="password"
                value={password}
                minLength={12}
                maxLength={1024}
                autoComplete="new-password"
                onChange={(event) => setPassword(event.target.value)}
                aria-invalid={passwordInvalid ? true : undefined}
                data-testid="instance-setup-password"
              />
              <FieldDescription className="text-[13px] leading-[18px]">
                {t("instanceSetup.password.help")}
              </FieldDescription>
            </Field>
            <Field className="gap-1.5" data-invalid={passwordInvalid ? true : undefined}>
              <FieldLabel htmlFor={`${id}-confirmation`}>
                {t("instanceSetup.password.confirm")}
              </FieldLabel>
              <Input
                id={`${id}-confirmation`}
                type="password"
                value={confirmation}
                minLength={12}
                maxLength={1024}
                autoComplete="new-password"
                onChange={(event) => setConfirmation(event.target.value)}
                aria-invalid={passwordInvalid ? true : undefined}
                data-testid="instance-setup-password-confirmation"
              />
              {passwordInvalid ? <FieldError>{passwordInvalid}</FieldError> : null}
            </Field>
            <label className="flex items-start gap-3 rounded-lg border p-4">
              <input
                type="checkbox"
                checked={exportMasterKey}
                onChange={(event) => setExportMasterKey(event.target.checked)}
                className="mt-0.5 size-4 accent-primary"
                data-testid="instance-setup-export-master-key"
              />
              <span className="grid gap-1">
                <span className="text-sm font-medium">{t("instanceSetup.backup.title")}</span>
                <span className="text-sm text-muted-foreground">
                  {t("instanceSetup.backup.body")}
                </span>
              </span>
            </label>
          </section>
        ) : null}
        {complete.isError ? <DataState state="error" line={setupError(complete.error, t)} /> : null}
        {step !== 1 ? (
          <div className="flex items-center gap-2 border-t pt-6">
            {step > 0 ? (
              <Button
                type="button"
                variant="outline"
                disabled={complete.isPending}
                onClick={() => {
                  setChecked(false);
                  setStep((current) => current - 1);
                }}
                data-testid="instance-setup-back"
              >
                {t("instanceSetup.back")}
              </Button>
            ) : null}
            {step === 0 ? (
              <Button
                type="button"
                className="ml-auto"
                onClick={next}
                data-testid="instance-setup-next"
              >
                {t("instanceSetup.next")}
              </Button>
            ) : (
              <Button
                type="button"
                className="ml-auto"
                pending={complete.isPending}
                onClick={() => submit()}
                data-testid="instance-setup-submit"
              >
                {t("instanceSetup.submit")}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </StandalonePage>
  );
}
