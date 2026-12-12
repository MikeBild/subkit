import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Panel } from "@ui/atoms/pill";
import { Skeleton } from "@ui/atoms/skeleton";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { absolute, runHref, settingsHref, workflowHref } from "@/app/links";
import { useSession } from "@/app/session";
import {
  Button,
  ConfirmDialog,
  DataState,
  SectionHeading,
  useConfirmTarget,
} from "@/components/cockpit/patterns";
import { reportFailure } from "@/lib/action-failure";
import type { TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import {
  type ChatPlatform,
  type ConfirmedWorkflow,
  confirmedWorkflows,
  confirmPlaces,
  waitingHeldRuns,
} from "../model/approval-settings-model";

const SECTION = "flex flex-col gap-3";
const HINT = "text-sm text-muted-foreground";
const ROW = "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3";
const LINK = "underline underline-offset-2";
const CONFIRMED_KEY = ["settings-approvals", "confirmed"] as const;
const HELD_KEY = ["settings-approvals", "held"] as const;
const HELD_SHOWN = 5;
const OFFERED_PLATFORMS: readonly ChatPlatform[] = ["telegram", "slack", "google_chat"];
const CONNECT_PATH: Readonly<Record<ChatPlatform, string>> = {
  telegram: "/settings/telegram",
  slack: settingsHref(null, { area: "channels" }),
  google_chat: settingsHref(null, { area: "channels" }),
  teams: settingsHref(null, { area: "channels" }),
};

function ApprovalRowsSkeleton() {
  return (
    <Panel className="px-4 py-1">
      <div className="divide-y">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className={ROW}>
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className={index % 2 ? "h-4 w-36" : "h-4 w-52"} />
              <Skeleton className="h-3 w-28" />
            </div>
            <Skeleton className="h-8 w-20 rounded-control" />
          </div>
        ))}
      </div>
    </Panel>
  );
}

export function ConfirmedWorkflows() {
  const { t, dateTime } = useI18n();
  const client = useQueryClient();
  const confirm = useConfirmTarget<ConfirmedWorkflow>();
  const list = useQuery({
    queryKey: CONFIRMED_KEY,
    queryFn: ({ signal }) =>
      apiCall("get", "/v1/workflows", { query: { limit: 200, status: "active" }, signal }),
  });
  const revoke = useMutation({
    mutationFn: (item: ConfirmedWorkflow) =>
      apiCall("post", "/v1/workflows/{id}/execution-authorities/{authority_id}/revoke", {
        path: { id: item.workflowId, authority_id: item.authorityId },
      }),
    onSuccess: (_result, item) => {
      toast.success(t("approvalSettings.confirmed.revoked", { name: item.name }));
      confirm.close();
    },
    onError: (error) => {
      confirm.close();
      reportFailure(t("approvalSettings.confirmed.revokeFailed"), error);
    },
    onSettled: (_result, _error, item) =>
      Promise.all([
        client.invalidateQueries({ queryKey: CONFIRMED_KEY }),
        client.invalidateQueries({ queryKey: ["attention"] }),
        client.invalidateQueries({ queryKey: ["workflow-authorities", item.workflowId] }),
      ]),
  });
  const items = list.data ? confirmedWorkflows(list.data.items) : [];
  return (
    <section className={SECTION} data-testid="settings-confirmed-workflows">
      <SectionHeading>{t("approvalSettings.confirmed.title")}</SectionHeading>
      <p className={HINT}>{t("approvalSettings.confirmed.hint")}</p>
      {list.isError ? (
        <p role="status" className={HINT} data-testid="settings-confirmed-load-failed">
          {t("approvalSettings.confirmed.loadFailed")}
        </p>
      ) : !list.data ? (
        <DataState
          state="loading"
          line={t("platform.inProgress")}
          skeleton={<ApprovalRowsSkeleton />}
          testId="settings-confirmed-loading"
        />
      ) : items.length === 0 ? (
        <p className={HINT} data-testid="settings-confirmed-empty">
          {t("approvalSettings.confirmed.empty")}
        </p>
      ) : (
        <Panel className="px-4 py-1">
          <ul className="divide-y" data-testid="settings-confirmed-list">
            {items.map((item) => (
              <li key={item.authorityId} className={ROW} data-testid="settings-confirmed-item">
                <div className="min-w-0 flex-1">
                  <a
                    className={`font-medium ${LINK}`}
                    data-testid="settings-confirmed-workflow-link"
                    href={absolute(workflowHref(item.workflowId))}
                  >
                    {item.name}
                  </a>
                  <p className="text-xs text-muted-foreground">
                    {t("approvalSettings.confirmed.line", {
                      version: item.version ?? "–",
                      date: item.since ? dateTime(item.since) : "–",
                    })}
                    {" · "}
                    {t("workflowApprovals.validity.untilRevoked")}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  aria-label={t("approvalSettings.confirmed.revokeItem", { name: item.name })}
                  onClick={() => confirm.ask(item)}
                  data-testid="settings-confirmed-revoke"
                >
                  {t("workflowApprovals.revoke")}
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <ConfirmDialog
        {...confirm.dialog()}
        object={t("approvalSettings.confirmed.object", { name: confirm.target?.name ?? "" })}
        verb={t("workflowApprovals.revoke")}
        consequence={t("approvalSettings.confirmed.revokeConsequence")}
        confirmLabel={t("workflowApprovals.revoke")}
        destructive
        pending={revoke.isPending}
        onConfirm={() => {
          if (confirm.target) revoke.mutate(confirm.target);
        }}
        testId="settings-confirmed-revoke-confirm"
      />
    </section>
  );
}

export function HeldRuns() {
  const { t, dateTime } = useI18n();
  const held = useQuery({
    queryKey: HELD_KEY,
    queryFn: ({ signal }) =>
      apiCall("get", "/v1/executions", { query: { held_effects: "true", limit: 20 }, signal }),
  });
  const candidates = (held.data?.items ?? [])
    .filter((run) => run.source_kind === "saved" && run.execution_environment === "prod")
    .slice(0, HELD_SHOWN * 2);
  const children = useQueries({
    queries: candidates.map((run) => ({
      queryKey: [...HELD_KEY, "released", run.id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiCall("get", "/v1/executions", {
          query: { parent_execution_id: run.id, limit: 1 },
          signal,
        }),
    })),
  });
  const settled = children.every((child) => child.data !== undefined || child.isError);
  const released = new Set(
    candidates
      .filter((_run, index) => (children[index]?.data?.items.length ?? 0) > 0)
      .map((run) => run.id),
  );
  const waiting = waitingHeldRuns(candidates, released).slice(0, HELD_SHOWN);
  const byId = new Map(candidates.map((run) => [run.id, run]));
  return (
    <section className={SECTION} data-testid="settings-held-runs">
      <SectionHeading>{t("approvalSettings.held.title")}</SectionHeading>
      <p className={HINT}>{t("approvalSettings.held.hint")}</p>
      {held.isError ? (
        <p role="status" className={HINT} data-testid="settings-held-load-failed">
          {t("approvalSettings.held.loadFailed")}
        </p>
      ) : !held.data || !settled ? (
        <DataState
          state="loading"
          line={t("platform.inProgress")}
          skeleton={<ApprovalRowsSkeleton />}
          testId="settings-held-loading"
        />
      ) : waiting.length === 0 ? (
        <p className={HINT} data-testid="settings-held-empty">
          {t("approvalSettings.held.empty")}
        </p>
      ) : (
        <Panel className="px-4 py-1">
          <ul className="divide-y" data-testid="settings-held-list">
            {waiting.map((id) => {
              const run = byId.get(id);
              const at = run?.finished_at ?? run?.created_at ?? null;
              return (
                <li key={id} className={ROW} data-testid="settings-held-item">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium [overflow-wrap:anywhere]">
                      {run?.workflow_name ?? t("approvalSettings.held.unnamed")}
                    </p>
                    {at ? (
                      <p className="text-xs text-muted-foreground">
                        {t("approvalSettings.held.line", { date: dateTime(at) })}
                      </p>
                    ) : null}
                  </div>
                  <a
                    className={`text-sm ${LINK}`}
                    href={absolute(runHref(id))}
                    data-testid="settings-held-open"
                  >
                    {t("approvalSettings.held.open")}
                  </a>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </section>
  );
}

export function ConfirmPlaces() {
  const { t, dateTime } = useI18n();
  const session = useSession();
  const readable = session.permissions.includes("chat_identity:read");
  const identities = useQuery({
    queryKey: ["chat-identities"],
    enabled: readable,
    queryFn: ({ signal }) => apiCall("get", "/v1/chat/identities", { signal }),
  });
  const places = confirmPlaces(
    identities.data?.items ?? null,
    session.principal.id,
    OFFERED_PLATFORMS,
  );
  const fixed: { id: string; label: TranslationKey; state: TranslationKey }[] = [
    {
      id: "cockpit",
      label: "approvalSettings.places.cockpit",
      state: "approvalSettings.places.cockpitState",
    },
    { id: "cli", label: "approvalSettings.places.cli", state: "approvalSettings.places.cliState" },
  ];
  return (
    <section className={SECTION} data-testid="settings-confirm-places">
      <SectionHeading>{t("approvalSettings.places.title")}</SectionHeading>
      <p className={HINT}>{t("approvalSettings.places.hint")}</p>
      <Panel className="px-4 py-1">
        <ul className="divide-y" data-testid="settings-confirm-places-list">
          {fixed.map((place) => (
            <li key={place.id} className={ROW} data-testid={`settings-confirm-place-${place.id}`}>
              <span className="font-medium">{t(place.label)}</span>
              <span className={HINT}>{t(place.state)}</span>
            </li>
          ))}
          {places.map((place) => (
            <li
              key={place.platform}
              className={ROW}
              data-testid={`settings-confirm-place-${place.platform}`}
              data-linked={place.linkedAt ? "true" : "false"}
            >
              <span className="font-medium">
                {t(`approvalSettings.places.${place.platform}` as TranslationKey)}
              </span>
              {place.linkedAt ? (
                <span className={HINT}>
                  {t("approvalSettings.places.linked", { date: dateTime(place.linkedAt) })}
                </span>
              ) : (
                <span className="flex items-center gap-3">
                  <span className={HINT}>{t("approvalSettings.places.notLinked")}</span>
                  <a
                    className={`text-sm ${LINK}`}
                    href={absolute(CONNECT_PATH[place.platform])}
                    data-testid={`settings-confirm-place-${place.platform}-connect`}
                  >
                    {t("approvalSettings.places.connect")}
                  </a>
                </span>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      <p className={HINT}>{t("approvalSettings.places.cockpitOnly")}</p>
    </section>
  );
}
