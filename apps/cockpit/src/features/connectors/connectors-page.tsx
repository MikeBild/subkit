import { brokerProviderNames, brokerProviderSlugs } from "@shared/broker-providers.ts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import type { Tone } from "@ui/atoms/pill";
import { entityKindOf } from "@ui/lib/flow-vocabulary";
import { RUN_DAYS, type RunOutcome } from "@ui/lib/run-history";
import { EmptyState } from "@ui/molecules/empty-state";
import { ErrorNotice } from "@ui/molecules/error-notice";
import { Collection, type CollectionEntry } from "@ui/organisms/collection";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@ui/organisms/dialog";
import { Bot, Plug } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { absolute, chatNewHref, connectorHref } from "@/app/links";
import { subscribeLiveFrames } from "@/app/live-events";
import { useSession } from "@/app/session";
import { Button } from "@/components/cockpit/patterns/controls";
import { TopPageHeader } from "@/components/cockpit/patterns/page-header";
import { Screen } from "@/components/cockpit/patterns/screen";
import { useUrlCollection } from "@/components/cockpit/use-url-collection";
import { ForbiddenState } from "@/components/failure-state";
import { CatalogSummary } from "@/features/catalog";
import { useBrokerSignIn } from "@/features/connectors/hooks/use-broker-sign-in";
import { useConnectorCardActions } from "@/features/connectors/hooks/use-connector-card-actions";
import {
  allPages,
  ChatMenu,
  ListPartialNotice,
  useLegacySearch,
  usePageMenu,
} from "@/features/knowledge";
import { CreateAction } from "@/features/workflows";
import { humanizeCategory } from "@/features/workflows/model";
import { categoryOfFilter } from "@/lib/catalog-collection";
import { formatRelativeTime } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { plural } from "@/lib/plural";
import { useConnectorUsage } from "./hooks/use-connector-usage";
import {
  attentionFromSearch,
  type ConnectorCard,
  connectorCard,
  connectorCollectionConfig,
  HEALTH_TONE,
  signinFinished,
  signinStrip,
  sortCards,
  type TestOutcome,
  usageBySlug,
} from "./model/connectors-model";
import { ConnectorOnboarding } from "./ui/connector-onboarding";
import { ConnectorSettingsPanel } from "./ui/connector-settings-panel";

const LIMIT = 200;
const NO_USE: readonly RunOutcome[] = Array.from({ length: RUN_DAYS }, (): RunOutcome => "none");
const TESTED_TONE = {
  ok: "success",
  unverified: "info",
  slow: "warning",
  failed: "error",
} as const;

export function ConnectorsPage() {
  const session = useSession();
  const can = (p: string) => session.permissions.includes(p);
  useLegacySearch("connectors");
  if (!can("connector:read"))
    return (
      <Screen testId="connectors-cards">
        <ForbiddenState />
      </Screen>
    );
  return <ConnectorsScreen />;
}

function ConnectorsScreen() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const session = useSession();
  const can = (p: string) => session.permissions.includes(p);
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const connectors = useQuery({
    queryKey: ["catalog", "connectors", "cards"],
    queryFn: () =>
      allPages((offset) => apiCall("get", "/v1/connectors", { query: { limit: LIMIT, offset } })),
  });
  const workflows = useQuery({
    queryKey: ["catalog-workflow-index"],
    enabled: can("workflow:read"),
    queryFn: () => apiCall("get", "/v1/workflows", { query: { limit: LIMIT } }),
  });
  const showUsage = can("stats:read");
  const usage = useConnectorUsage(showUsage);
  const cards = useMemo(() => {
    const used = usageBySlug(workflows.data?.items ?? []);
    return sortCards(
      (connectors.data?.items ?? []).map((c) => connectorCard(c, used.get(c.slug) ?? 0)),
    );
  }, [connectors.data, workflows.data]);
  const other = t("catalog.categoryOther");
  const config = useMemo(
    () =>
      connectorCollectionConfig(cards, {
        all: t("common.all"),
        attention: t("cn.filter.attention"),
        noGroup: t("kn.groups.all"),
        category: t("kn.groups.category"),
        kind: t("kn.groups.kind"),
        status: t("kn.groups.status"),
        categoryName: (category) => humanizeCategory(category, other),
        kindName: (kind) => (kind ? t(`catalog.kind.${kind}`) : t("cn.kind.none")),
        healthName: (health) => t(`cn.health.${health}`),
      }),
    [cards, t, other],
  );
  const model = useUrlCollection(cards, config, {
    defaultState: attentionFromSearch(search) === "not_ok" ? { filter: "attention" } : undefined,
  });
  const menu = usePageMenu({
    pkg: "connector",
    categories: "connector",
    category: categoryOfFilter(model.result.filter),
  });
  const client = useQueryClient();
  const [broker, setBroker] = useState<ConnectorCard | null>(null);
  const tested = (id: string, outcome: TestOutcome) => {
    const name = cards.find((c) => c.id === id)?.name ?? "";
    toast[TESTED_TONE[outcome]](name, { description: t(`cn.tested.${outcome}`) });
  };
  const { signIn, test } = useConnectorCardActions({ navigate, t, onTested: tested });
  useEffect(
    () =>
      subscribeLiveFrames((event, data) => {
        const finished = signinFinished(event, data);
        if (!finished) return;
        const strip = signinStrip(finished);
        toast[strip.tone === "success" ? "success" : "error"](t(strip.key), {
          ...(finished.reason ? { description: finished.reason } : {}),
        });
        void client.invalidateQueries({ queryKey: ["catalog", "connectors"] });
      }),
    [client, t],
  );
  const canTest = can("connector:write") || can("connector:read");
  const canBrokerSignIn = can("connector:oauth") && can("vault:write");
  const action = (c: ConnectorCard): CollectionEntry["action"] => {
    if (c.health === "clientRejected")
      return {
        label: t("connectorStrip.action.enterClient"),
        onAction: () => void navigate({ to: connectorHref(c.id) }),
      };
    if (c.health === "reauth") return { label: t("cn.relogin"), onAction: () => signIn.mutate(c) };
    const provider = brokerProvider(c);
    if (provider && canBrokerSignIn)
      return {
        label: t("connectorBroker.connect", { service: brokerProviderNames[provider] }),
        onAction: () => setBroker(c),
      };
    return canTest ? { label: t("cn.test"), onAction: () => test.mutate(c) } : undefined;
  };
  const entry = (c: ConnectorCard): CollectionEntry => ({
    title: c.name,
    sub: [
      t(c.env === "prod" ? "cn.env.prod" : "cn.env.test"),
      c.kind ? t(`catalog.kind.${c.kind}`) : t("cn.kind.none"),
      c.tools === null
        ? null
        : t(
            c.tools === 1 ? "connectorDetail.tools.count.one" : "connectorDetail.tools.count.other",
            { count: c.tools },
          ),
      plural(t, "cn.usedBy", c.usedBy),
    ]
      .filter(Boolean)
      .join(" · "),
    lead: entityKindOf(c.name) ?? "plug",
    status: { label: t(`cn.health.${c.health}`), tone: HEALTH_TONE[c.health] satisfies Tone },
    bars: showUsage ? (usage.get(c.id) ?? NO_USE) : undefined,
    meta: t("cn.lastSync", { when: formatRelativeTime(locale, c.lastSync) }),
    action: action(c),
    onOpen: () => void navigate({ to: connectorHref(c.id) }),
  });
  const create = can("connector:write") ? (
    <CreateAction kind="connector" canChat={can("conversation:write")} testId="connectors-create" />
  ) : can("conversation:write") ? (
    <Button asChild variant="outline">
      <a
        data-testid="connectors-chat"
        href={absolute(chatNewHref({ prompt: t("resource.connectors.action") }))}
      >
        <Bot className="size-4" aria-hidden />
        {t("resource.connectors.action")}
      </a>
    </Button>
  ) : null;
  const loaded = connectors.data;
  const shown = model.result.shown.length;
  const provider = broker ? brokerProvider(broker) : null;
  return (
    <Screen testId="connectors-cards">
      <TopPageHeader
        title={t("resource.connectors.title")}
        summary={
          !loaded || cards.length > 0 ? (
            <CatalogSummary
              loading={!loaded}
              kind="connector"
              text={t(
                shown === 1
                  ? "resource.connectors.summary.one"
                  : "resource.connectors.summary.other",
                { count: shown },
              )}
              testId="cn-summary"
            />
          ) : undefined
        }
        help={t("cn.help")}
        action={create ?? undefined}
        menu={<ChatMenu items={menu.items} prompts={[]} />}
      />
      {!loaded ? (
        connectors.isError ? (
          <ErrorNotice
            kind="pageFailed"
            rows={[]}
            primary={{ label: t("kn.retry"), onClick: () => void connectors.refetch() }}
          />
        ) : (
          <Collection
            model={model}
            entry={entry}
            loading
            skeleton={{ lead: "icon", bars: showUsage, action: true }}
          />
        )
      ) : cards.length === 0 ? (
        can("connector:write") ? (
          <ConnectorOnboarding canChat={can("conversation:write")} />
        ) : (
          <EmptyState icon={Plug} title={t("resource.connectors.empty")} />
        )
      ) : (
        <>
          <ListPartialNotice loaded={loaded} />
          <Collection model={model} entry={entry} />
        </>
      )}
      <ConnectorSettingsPanel />
      {broker && provider ? (
        <BrokerSignIn
          connector={broker}
          provider={provider}
          open
          onOpenChange={(open) => {
            if (!open) setBroker(null);
          }}
        />
      ) : null}
      {menu.dialogs}
    </Screen>
  );
}

type BrokerProvider = (typeof brokerProviderSlugs)[number];

function brokerProvider(connector: ConnectorCard): BrokerProvider | null {
  if (connector.method !== "account") return null;
  return brokerProviderSlugs.find((provider) => connector.account === provider) ?? null;
}

function BrokerSignIn({
  connector,
  provider,
  open,
  onOpenChange,
}: {
  connector: ConnectorCard;
  provider: BrokerProvider;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { t } = useI18n();
  const service = brokerProviderNames[provider];
  const text = (key: "connectorBroker.connect" | "connectorBroker.title") => t(key, { service });
  const completed = useCallback(() => onOpenChange(false), [onOpenChange]);
  const { authorizationUrl, failed, isStarting, reset, retry } = useBrokerSignIn({
    connector,
    provider,
    open,
    onCompleted: completed,
  });

  const close = (next: boolean) => {
    if (!next) {
      reset();
    }
    onOpenChange(next);
  };
  const reopen = () => {
    if (authorizationUrl) window.open(authorizationUrl, "_blank", "noopener,noreferrer");
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{text("connectorBroker.title")}</DialogTitle>
          <DialogDescription>
            {failed ? t("connectorBroker.failed") : t("connectorBroker.description")}
          </DialogDescription>
        </DialogHeader>
        {!failed ? (
          <p className="text-sm text-muted-foreground" role="status">
            {isStarting || !authorizationUrl
              ? t("connectorBroker.waiting")
              : t("connectorBroker.description")}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            data-testid="connector-broker-close"
            type="button"
            variant="ghost"
            onClick={() => close(false)}
          >
            {t("connectorBroker.close")}
          </Button>
          {failed ? (
            <Button data-testid="connector-broker-retry" type="button" onClick={retry}>
              {t("connectorBroker.retry")}
            </Button>
          ) : authorizationUrl ? (
            <Button data-testid="connector-broker-open" type="button" onClick={reopen}>
              {t("connectorBroker.open")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
