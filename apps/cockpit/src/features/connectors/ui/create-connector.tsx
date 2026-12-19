import type { components } from "@cli-core/engine-api/openapi";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Skeleton } from "@ui/atoms/skeleton";
import { cn } from "@ui/lib/utils";
import {
  KeyRound,
  LayoutTemplate,
  LockOpen,
  MessageSquare,
  PencilLine,
  UserCheck,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useReducer, useRef } from "react";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import { absolute, chatNewHref } from "@/app/links";
import { useSession } from "@/app/session";
import { createRefusal, slugify } from "@/components/cockpit/create-refusal";
import { ChoiceField, TextField } from "@/components/cockpit/form-field";
import {
  ChoiceCards,
  DataState,
  type DialogError,
  dialogFailure,
  FormDialog,
  SearchInput,
  WizardProgress,
} from "@/components/cockpit/patterns";
import {
  type ConnectorTemplate,
  createTemplateConnector,
  fetchTemplates,
  SIGN_IN_LABEL,
  sortedTemplates,
  TEMPLATES_KEY,
  type TemplateSignIn,
  takenConnectorSlugs,
  templateConnectProblem,
  templateKeyHeader,
  templateMatches,
  templateNeedsAddress,
  templateSignIn,
  useConnectorFinish,
} from "@/features/workflows";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { currentHost, serviceIdentity, templateIdentity } from "@/lib/service-icons";
import { useConfirmLocalCommand } from "../hooks/confirm-local-command";
import { attachCredential, useSignInServiceQuestion } from "../hooks/connector-credential";
import { credentialBody } from "../model/connector-detail-model";
import { popularTemplates, serviceHost, signInChipKey } from "../model/connector-view-model";
import {
  type ConnectorWizard,
  type ConnectorWizardEvent,
  connectorWizardReducer,
  type FieldValue,
} from "../model/connector-wizard";
import {
  afterCreateTab,
  type ConnectorSignIn,
  type ConnectorTarget,
  connectorCreateBody,
  defaultSignIn,
  draftCommandLine,
  EMPTY_LOCAL_COMMAND,
  EMPTY_OAUTH_CLIENT,
  EMPTY_TLS,
  type KeyMode,
  type LocalCommandFields,
  localConnectorErrorKey,
  type McpSource,
  manualConnectorProblem,
  manualCredentialBody,
  manualSourceProblem,
  mcpClientCredential,
  type OAuthClientFields,
  offersHeaderName,
  showsTls,
  type TlsFields,
  usesLocalCommand,
} from "../model/create-connector-model";
import { ConnectionGraphic } from "./connector-graphic";
import { ConnectorSignInFields } from "./connector-sign-in-fields";
import {
  CommandConfirmBody,
  confirmCommandFailure,
  LocalCommandFieldset,
  TlsFieldset,
} from "./local-command";
import { ServiceIcon } from "./service-icon";
import { SignInServiceConfirm } from "./sign-in-service-confirm";

type CreatedConnector = Awaited<ReturnType<typeof createTemplateConnector>>;
type CreateConnectorRequest = components["schemas"]["CreateConnectorBody"];

const POPULAR_IN_WIZARD = 12;
const TEMPLATE_GRID = "grid grid-cols-2 gap-2 sm:grid-cols-3";
const TEMPLATE_OPTION =
  "flex w-full min-w-0 items-center gap-2 rounded-lg border p-3 text-left text-sm";
const TEMPLATE_NAME_WIDTHS = ["w-20", "w-24", "w-16", "w-28"] as const;

function TemplateOptionsSkeleton() {
  return (
    <ul aria-hidden className={TEMPLATE_GRID} data-slot="template-options-skeleton">
      {Array.from({ length: POPULAR_IN_WIZARD }, (_, index) => (
        <li key={index} className="min-w-0">
          <div className={TEMPLATE_OPTION}>
            <Skeleton className="size-[18px] shrink-0 rounded-sm" />
            <span className="flex h-5 min-w-0 items-center">
              <Skeleton
                className={cn("h-3.5", TEMPLATE_NAME_WIDTHS[index % TEMPLATE_NAME_WIDTHS.length])}
              />
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function SignInChoiceSkeleton() {
  return (
    <div aria-hidden className="grid gap-3 sm:grid-cols-2" data-slot="sign-in-choice-skeleton">
      <div className="grid grid-cols-[36px_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-lg border px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)] sm:gap-y-1 sm:p-4">
        <Skeleton className="row-span-2 size-9 rounded-md sm:row-span-1 sm:mb-2" />
        <span className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-32" />
        </span>
        <span className="flex h-4 items-center">
          <Skeleton className="h-3 w-2/3" />
        </span>
      </div>
    </div>
  );
}

const MANUAL_AUTH: Record<ConnectorSignIn, string> = {
  account: "oauth2",
  key: "bearer",
  none: "none",
};

export type ConnectorWizardStart =
  | { way: "how" }
  | { way: "template"; template?: string }
  | { way: "manual" };

type Step = "how" | "service" | "signin" | "review" | "confirm" | "recipient";
type Way = "template" | "manual";

interface CreateFields {
  way: Way;
  chosen: string | null;
  query: string;
  address: string;
  secret: string;
  header: string;
  target: ConnectorTarget;
  source: McpSource;
  signIn: ConnectorSignIn | null;
  keyMode: KeyMode;
  command: LocalCommandFields;
  tls: TlsFields;
  name: string;
  description: string;
  oauth: OAuthClientFields;
  created: CreatedConnector | null;
}
type CreateWizard = ConnectorWizard<CreateFields, Step, DialogError>;
type CreateEvent = ConnectorWizardEvent<CreateFields, Step, DialogError>;
const createWizardReducer = (state: CreateWizard, event: CreateEvent) =>
  connectorWizardReducer(state, event);

function freshCreateWizard(from: ConnectorWizardStart): CreateWizard {
  return {
    step:
      from.way === "how" ? "how" : from.way === "template" && from.template ? "signin" : "service",
    error: null,
    fields: {
      way: from.way === "manual" ? "manual" : "template",
      chosen: from.way === "template" ? (from.template ?? null) : null,
      query: "",
      address: "",
      secret: "",
      header: "",
      target: "web",
      source: "address",
      signIn: null,
      keyMode: "bearer",
      command: EMPTY_LOCAL_COMMAND,
      tls: EMPTY_TLS,
      name: "",
      description: "",
      oauth: EMPTY_OAUTH_CLIENT,
      created: null,
    },
  };
}

const STEPS: readonly Exclude<Step, "confirm" | "recipient">[] = [
  "how",
  "service",
  "signin",
  "review",
];

const STEP_KEYS = {
  how: "wizard.step.how",
  service: "connectorWizard.step.service",
  signin: "connectorWizard.step.signin",
  review: "wizard.step.review",
} as const;

const WAY_CARD: Record<
  ConnectorSignIn,
  { icon: ReactNode; title: TranslationKey; line: TranslationKey }
> = {
  account: {
    icon: <UserCheck />,
    title: "create.connector.signIn.account",
    line: "connectorWizard.signIn.accountLine",
  },
  key: {
    icon: <KeyRound />,
    title: "create.connector.signIn.key",
    line: "connectorWizard.signIn.keyLine",
  },
  none: {
    icon: <LockOpen />,
    title: "create.connector.signIn.none",
    line: "connectorWizard.signIn.noneLine",
  },
};

function ConnectorProgress({ step }: { step: Step }) {
  const { t } = useI18n();
  return (
    <WizardProgress
      steps={STEPS.map((entry) => t(STEP_KEYS[entry]))}
      current={STEPS.indexOf(step === "confirm" || step === "recipient" ? "review" : step)}
      testId="create-connector-progress"
    />
  );
}

function ServiceGrid({
  templates,
  chosen,
  onChoose,
  query,
  onQuery,
  pending,
  failed,
  onRetry,
}: {
  templates: readonly ConnectorTemplate[];
  chosen: string | null;
  onChoose(slug: string): void;
  query: string;
  onQuery(query: string): void;
  pending: boolean;
  failed: boolean;
  onRetry(): void;
}) {
  const { t } = useI18n();
  const shown = query.trim()
    ? templates.filter((template) => templateMatches(template, query))
    : popularTemplates(templates, POPULAR_IN_WIZARD);
  return (
    <div className="flex flex-col gap-3" data-testid="create-template-list">
      <SearchInput
        value={query}
        onChange={onQuery}
        label={t("connectorWizard.searchService")}
        testId="create-template-search"
      />
      {failed ? (
        <DataState state="error" line={t("create.template.loadFailed")} onRetry={onRetry} />
      ) : pending ? (
        <DataState
          state="loading"
          line={t("platform.inProgress")}
          skeleton={<TemplateOptionsSkeleton />}
          testId="create-template-loading"
        />
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("create.template.noMatches")}</p>
      ) : (
        <ul className={TEMPLATE_GRID}>
          {shown.map((template) => (
            <li key={template.slug} className="min-w-0">
              <button
                type="button"
                onClick={() => onChoose(template.slug)}
                aria-pressed={chosen === template.slug}
                className={cn(
                  TEMPLATE_OPTION,
                  "transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  chosen === template.slug && "border-foreground ring-1 ring-foreground",
                )}
                data-testid={`create-template-${template.slug}`}
              >
                <ServiceIcon
                  service={templateIdentity(template.slug, template.base_url)}
                  className="size-[18px]"
                />
                <span className="min-w-0 truncate">{template.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function signInOfTemplate(template: ConnectorTemplate): ConnectorSignIn | null {
  const way = templateSignIn(template);
  return way === "account" || way === "key" || way === "none" ? way : null;
}

export function CreateConnectorDialog({
  open,
  onOpenChange,
  canChat,
  start = { way: "how" },
  environment,
  onCreated,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  canChat: boolean;
  start?: ConnectorWizardStart;
  environment?: "dev" | "prod";
  onCreated?: (connector: CreatedConnector) => void;
}) {
  const { t, tn } = useI18n();
  const session = useSession();
  const callbackUrl = session.oauth_callback_url;
  const finish = useConnectorFinish(onCreated);
  const [wizard, dispatch] = useReducer(createWizardReducer, start, freshCreateWizard);
  const { step, error } = wizard;
  const {
    way,
    chosen,
    query,
    address,
    secret,
    header,
    target,
    source,
    keyMode,
    command,
    tls,
    name,
    description,
    oauth,
    created,
  } = wizard.fields;
  const signIn = wizard.fields.signIn ?? defaultSignIn(target, source, address);
  const local = usesLocalCommand(target, source);
  const canConfirmCommand = session.permissions.includes("connector:confirm_local_command");
  const edit = <K extends keyof CreateFields>(key: K, value: FieldValue<CreateFields, K>) =>
    dispatch({ type: "edit", key, value } as CreateEvent);
  const set =
    <K extends keyof CreateFields>(key: K) =>
    (value: CreateFields[K]) =>
      edit(key, value);
  const fail = (problem: DialogError) => dispatch({ type: "fail", error: problem });
  const templates = useQuery({ queryKey: TEMPLATES_KEY, enabled: open, queryFn: fetchTemplates });
  const existing = useQuery({
    queryKey: ["connectors", "templates-in-use"],
    enabled: open,
    queryFn: () => apiCall("get", "/v1/connectors", { query: { limit: 1000 } }),
  });
  const sorted = useMemo(() => sortedTemplates(templates.data?.items ?? []), [templates.data]);
  const template =
    way === "template" && chosen ? (sorted.find((item) => item.slug === chosen) ?? null) : null;
  const prefilled = useRef<string | null>(null);
  useEffect(() => {
    if (!template || prefilled.current === template.slug) return;
    prefilled.current = template.slug;
    edit("address", (current) => current || (template.base_url ?? ""));
  }, [template]);
  const refuse = (failure: unknown) => {
    const key = failure instanceof ApiError ? localConnectorErrorKey(failure.code) : null;
    return key ? t(key) : createRefusal(failure, t("create.connector.taken"), t);
  };
  const reset = () => {
    prefilled.current = null;
    dispatch({ type: "reset", to: freshCreateWizard(start) });
  };
  const connectTemplate = useMutation({
    mutationFn: async (picked: ConnectorTemplate) => {
      const keyHeader = templateKeyHeader(picked);
      const connector = await createTemplateConnector(
        picked,
        await takenConnectorSlugs(),
        templateNeedsAddress(picked) ? address : undefined,
        environment,
      );
      const keyed = templateSignIn(picked) === "key";
      if (keyed) {
        const credential = credentialBody(picked.auth_type, secret, keyHeader ?? header);
        if (credential)
          await apiCall("post", "/v1/connectors/{id}/credentials", {
            path: { id: connector.id },
            body: credential,
          });
      }
      return {
        connector,
        keyed,
        tab: picked.driver === "mcp" ? ("tools" as const) : ("overview" as const),
      };
    },
    onSuccess: async ({ connector, keyed, tab }) => {
      onOpenChange(false);
      reset();
      await finish(connector, { keyed, tab });
    },
    onError: (failure) => fail(dialogFailure(refuse(failure), failure)),
  });
  const credential = manualCredentialBody({
    target,
    source,
    signIn,
    keyMode,
    header,
    secret,
    command,
  });
  const keyed = !local && credential !== null;
  const done = async (connector: CreatedConnector) => {
    onOpenChange(false);
    reset();
    await finish(connector, { keyed, tab: afterCreateTab(target) });
  };
  const recipient = useSignInServiceQuestion({
    onSaved: async () => {
      if (created) await done(created);
    },
    onError: (failure) => fail(dialogFailure(refuse(failure), failure)),
  });
  const connectManual = useMutation({
    mutationFn: async () => {
      const body = {
        ...connectorCreateBody({
          target,
          signIn,
          name,
          slug: slugify(name),
          address,
          oauth,
          source,
          keyMode,
          command,
          tls,
        }),
        ...(environment ? { environment } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      };
      const connector = await apiCall("post", "/v1/connectors", {
        body: body as CreateConnectorRequest,
      });
      for (const body of [credential, local ? null : mcpClientCredential(target, signIn, oauth)])
        if (body) {
          const question = await attachCredential(connector.id, body);
          if (question) return { connector, question };
        }
      return { connector, question: null };
    },
    onSuccess: async ({ connector, question }) => {
      if (question) {
        edit("created", connector);
        recipient.ask(question);
        goTo("recipient");
        return;
      }
      if (!local || !canConfirmCommand) return done(connector);
      edit("created", connector);
      goTo("confirm");
    },
    onError: (failure) => fail(dialogFailure(refuse(failure), failure)),
  });
  const allowCommand = useConfirmLocalCommand({
    onSuccess: async () => {
      toast.success(t("connectorLocal.confirm.done"));
      if (created) await done(created);
    },
    onError: (failure) => fail(dialogFailure(confirmCommandFailure(failure, t), failure)),
  });
  const pending =
    connectTemplate.isPending ||
    connectManual.isPending ||
    allowCommand.isPending ||
    recipient.pending;
  const close = (next: boolean) => {
    if (pending) return;
    if (!next && created) {
      void done(created);
      return;
    }
    onOpenChange(next);
    if (!next) reset();
  };
  const goTo = (next: Step) => {
    dispatch({ type: "go", step: next });
  };

  const asksHeader = (picked: ConnectorTemplate) =>
    templateSignIn(picked) === "key" && picked.auth_type === "header" && !templateKeyHeader(picked);
  const templateProblem = (picked: ConnectorTemplate) =>
    templateConnectProblem({
      signIn: templateSignIn(picked),
      needsAddress: templateNeedsAddress(picked),
      address,
      secret,
      header: asksHeader(picked) ? header : null,
      callbackUrl,
    });
  const manualProblem = () =>
    manualConnectorProblem({
      target,
      signIn,
      slug: slugify(name),
      address,
      secret,
      oauth,
      callbackUrl,
      source,
      keyMode,
      header,
      command,
    });

  const frame = (p: {
    body: ReactNode;
    submit: { label: string; pending?: boolean; disabled?: boolean };
    onSubmit(): void;
    back?: Step;
  }) => (
    <FormDialog
      open={open}
      onOpenChange={close}
      title={t("resource.connectors.action")}
      size="wide"
      step={step}
      back={
        p.back
          ? {
              label: t("create.back"),
              onClick: () => goTo(p.back as Step),
              testId: "create-connector-back",
            }
          : undefined
      }
      submit={{ ...p.submit, testId: "create-connector-next" }}
      onSubmit={p.onSubmit}
      error={error}
      testId="create-connector-dialog"
    >
      <ConnectorProgress step={step} />
      {p.body}
    </FormDialog>
  );

  if (step === "how")
    return (
      <FormDialog
        open={open}
        onOpenChange={close}
        title={t("resource.connectors.action")}
        size="wide"
        step="how"
        testId="create-connector-dialog"
      >
        <ConnectorProgress step="how" />
        <ChoiceCards
          items={[
            ...(canChat
              ? [
                  {
                    icon: <MessageSquare />,
                    title: t("create.connector.chat"),
                    line: t("create.connector.chatLine"),
                    onSelect: () =>
                      window.location.assign(
                        absolute(chatNewHref({ prompt: t("create.connector.prompt") })),
                      ),
                    testId: "create-connector-chat",
                  },
                ]
              : []),
            {
              icon: <LayoutTemplate />,
              title: t("create.template.card"),
              line: t("create.connector.templateLine"),
              onSelect: () => {
                edit("way", "template");
                goTo("service");
              },
              testId: "create-connector-template",
            },
            {
              icon: <PencilLine />,
              title: t("create.byHand"),
              line: t("create.connector.byHandLine"),
              onSelect: () => {
                edit("way", "manual");
                goTo("service");
              },
              testId: "create-connector-manual",
            },
          ]}
        />
      </FormDialog>
    );

  if (step === "service" && way === "template")
    return frame({
      back: "how",
      body: (
        <ServiceGrid
          templates={sorted}
          chosen={chosen}
          onChoose={(slug) => {
            edit("chosen", slug);
            edit("address", sorted.find((item) => item.slug === slug)?.base_url ?? "");
            edit("secret", "");
            edit("header", "");
            fail(null);
          }}
          query={query}
          onQuery={set("query")}
          pending={templates.isPending}
          failed={templates.isError}
          onRetry={() => void templates.refetch()}
        />
      ),
      submit: { label: t("wizard.next"), disabled: !chosen },
      onSubmit: () => (chosen ? goTo("signin") : fail(t("connectorWizard.serviceMissing"))),
    });

  if (step === "service")
    return frame({
      back: "how",
      body: (
        <>
          <ChoiceField<ConnectorTarget>
            label={t("create.connector.target")}
            value={target}
            onChange={set("target")}
            help={t("create.connector.targetHelp")}
            testId="create-connector-target"
            options={[
              { value: "web", label: t("create.connector.target.web") },
              { value: "mcp", label: t("create.connector.target.mcp") },
            ]}
          />
          <TextField
            id="create-connector-name"
            label={t("create.name")}
            placeholder={t("create.connector.namePlaceholder")}
            value={name}
            onChange={set("name")}
          />
          <TextField
            id="create-connector-description"
            label={t("create.connector.description")}
            value={description}
            onChange={set("description")}
          />
          {target === "mcp" ? (
            <ChoiceField<McpSource>
              label={t("create.connector.source")}
              value={source}
              onChange={set("source")}
              help={t("create.connector.sourceHelp")}
              testId="create-connector-source"
              options={[
                { value: "address", label: t("create.connector.source.address") },
                { value: "command", label: t("create.connector.source.command") },
              ]}
            />
          ) : null}
          {local ? (
            <LocalCommandFieldset
              idPrefix="create-connector"
              value={command}
              onChange={set("command")}
            />
          ) : (
            <TextField
              id="create-connector-address"
              type="url"
              label={t("create.connector.address")}
              placeholder={
                target === "mcp" ? "https://mcp.example.com/mcp" : "https://api.example.com"
              }
              value={address}
              onChange={set("address")}
              mono
            />
          )}
          {showsTls(target, source, address) ? (
            <TlsFieldset idPrefix="create-connector" value={tls} onChange={set("tls")} />
          ) : null}
        </>
      ),
      submit: { label: t("wizard.next") },
      onSubmit: () => {
        const problem = manualSourceProblem({
          target,
          source,
          slug: slugify(name),
          address,
          command,
        });
        if (problem) return fail(t(problem));
        goTo(local ? "review" : "signin");
      },
    });

  if (step === "signin" && way === "template" && !template)
    return frame({
      back: "service",
      body: templates.isPending ? (
        <DataState
          state="loading"
          line={t("platform.inProgress")}
          skeleton={<SignInChoiceSkeleton />}
          testId="create-connector-signin-loading"
        />
      ) : (
        <DataState
          state="error"
          line={t("create.template.loadFailed")}
          error={templates.error}
          onRetry={() => void templates.refetch()}
          testId="create-template-load-failed"
        />
      ),
      submit: { label: t("wizard.next"), disabled: true },
      onSubmit: () => undefined,
    });

  if (step === "signin" && template) {
    const templateWay = signInOfTemplate(template);
    const second = (existing.data?.items ?? []).some(
      (item) => item.template_slug === template.slug,
    );
    return frame({
      back: "service",
      body: (
        <>
          {templateWay ? (
            <ChoiceCards
              items={[
                {
                  icon: WAY_CARD[templateWay].icon,
                  title: t(WAY_CARD[templateWay].title),
                  line: t(WAY_CARD[templateWay].line, { service: template.name }),
                  selected: true,
                  onSelect: () => undefined,
                  testId: `create-connector-signin-${templateWay}`,
                },
              ]}
            />
          ) : (
            <p className="text-sm" data-testid="create-connector-signin-other">
              {t(SIGN_IN_LABEL[templateSignIn(template)])}
            </p>
          )}
          {templateNeedsAddress(template) ? (
            <TextField
              id="create-template-address"
              type="url"
              label={t("create.connector.address")}
              value={address}
              onChange={set("address")}
              mono
            />
          ) : null}
          {asksHeader(template) ? (
            <TextField
              id="create-template-header"
              label={t("create.template.header")}
              value={header}
              onChange={set("header")}
              mono
            />
          ) : null}
          {templateSignIn(template) === "key" ? (
            <TextField
              id="create-template-secret"
              type="password"
              label={t("create.connector.secret")}
              placeholder={t("create.connector.secretPlaceholder")}
              help={t("create.template.secretHelp")}
              value={secret}
              onChange={set("secret")}
            />
          ) : null}
          {template.recipes.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              {tn("create.template.readyLine", template.recipes.length)}
            </p>
          ) : null}
          {second ? (
            <p className="text-sm text-muted-foreground" data-testid="create-template-second">
              {t("create.template.second", { name: template.name })}
            </p>
          ) : null}
        </>
      ),
      submit: { label: t("wizard.next") },
      onSubmit: () => {
        const problem = templateProblem(template);
        if (problem) return fail(t(problem));
        goTo("review");
      },
    });
  }

  if (step === "signin")
    return frame({
      back: "service",
      body: (
        <>
          <ChoiceCards
            items={(["account", "key", "none"] as const).map((entry) => ({
              icon: WAY_CARD[entry].icon,
              title: t(WAY_CARD[entry].title),
              line: t(WAY_CARD[entry].line, {
                service: name.trim() || t("connectorWizard.theService"),
              }),
              selected: signIn === entry,
              onSelect: () => edit("signIn", entry),
              testId: `create-connector-signin-${entry}`,
            }))}
          />
          <ConnectorSignInFields
            idPrefix="create-connector"
            testId="create-connector-signin"
            target={target}
            signIn={signIn}
            onSignIn={(next) => edit("signIn", next)}
            secret={secret}
            onSecret={set("secret")}
            keepsKey={false}
            keepsClientSecret={false}
            oauth={oauth}
            onOAuth={set("oauth")}
            callbackUrl={callbackUrl}
            choice={false}
            {...(offersHeaderName(target, signIn)
              ? {
                  keyMode,
                  onKeyMode: set("keyMode"),
                  header,
                  onHeader: set("header"),
                }
              : {})}
          />
        </>
      ),
      submit: { label: t("wizard.next") },
      onSubmit: () => {
        const problem = manualProblem();
        if (problem) return fail(t(problem));
        goTo("review");
      },
    });

  if (step === "recipient" && recipient.question)
    return frame({
      body: <SignInServiceConfirm issuer={recipient.question.issuer} />,
      submit: { label: t("connectorSignInService.confirm"), pending: recipient.pending },
      onSubmit: () => {
        fail(null);
        recipient.confirm();
      },
    });

  if (step === "confirm" && created)
    return frame({
      body: (
        <>
          <p className="text-sm font-medium">{t("connectorLocal.confirm.title")}</p>
          <p className="text-sm text-muted-foreground">{t("connectorLocal.confirm.body")}</p>
          <CommandConfirmBody line={draftCommandLine(command)} testId="create-connector-confirm" />
        </>
      ),
      submit: { label: t("connectorLocal.confirm.allow"), pending: allowCommand.isPending },
      onSubmit: () => {
        fail(null);
        allowCommand.mutate({ id: created.id, config: created.config });
      },
    });

  const serviceName = template ? template.name : name.trim();
  const reviewWay: TemplateSignIn = template ? templateSignIn(template) : signIn;
  const reviewAddress = template
    ? templateNeedsAddress(template)
      ? address
      : template.base_url
    : address;
  return frame({
    back: !template && local ? "service" : "signin",
    body: (
      <>
        <ConnectionGraphic
          workspace={session.tenant.display_name}
          service={
            template
              ? templateIdentity(template.slug, reviewAddress)
              : serviceIdentity({ display_name: serviceName, base_url: address }, currentHost())
          }
          serviceName={serviceName}
          serviceLine={
            !template && local ? command.command.trim() : serviceHost(reviewAddress ?? null)
          }
          way={reviewWay}
          wayLabel={t(signInChipKey(template ? template.auth_type : MANUAL_AUTH[signIn]))}
          tone="info"
          stateLine={t("connectorWizard.review.state")}
          testId="create-connector-graphic"
        />
        {!template && local ? (
          <CommandConfirmBody line={draftCommandLine(command)} testId="create-connector-review" />
        ) : null}
        <p className="text-sm" data-testid="create-connector-review-line">
          {t(
            reviewWay === "account"
              ? "connectorWizard.review.account"
              : reviewWay === "key"
                ? "connectorWizard.review.key"
                : "connectorWizard.review.other",
            { service: serviceName },
          )}
        </p>
      </>
    ),
    submit: { label: t("create.template.connect"), pending },
    onSubmit: () => {
      fail(null);
      if (template) {
        const problem = templateProblem(template);
        if (problem) return fail(t(problem));
        return connectTemplate.mutate(template);
      }
      const problem = manualProblem();
      if (problem) return fail(t(problem));
      connectManual.mutate();
    },
  });
}
