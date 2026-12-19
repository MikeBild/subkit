import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Panel, Pill } from "@ui/atoms/pill";
import { Skeleton } from "@ui/atoms/skeleton";
import { EmptyState } from "@ui/molecules/empty-state";
import { ErrorNotice } from "@ui/molecules/error-notice";
import { BookOpenCheck } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import {
  APPROVAL_RULES_KEY,
  type ApprovalRule,
  acceptApprovalRule,
  dismissApprovalRule,
  listApprovalRules,
  renewApprovalRule,
  revokeApprovalRule,
} from "@/api/approval-rules";
import {
  Button,
  ConfirmDialog,
  DataState,
  IconTile,
  SectionHeading,
  SectionSubheading,
  useConfirmTarget,
} from "@/components/cockpit/patterns";
import { ruleName } from "@/features/chat";
import { useConnectorNames } from "@/features/connectors";
import { AskFirstSwitch, namedConnector, RuleFacts, ruleDates, splitRules } from "@/features/rules";
import { reportFailure } from "@/lib/action-failure";
import { errorRows } from "@/lib/error-rows";
import { useI18n } from "@/lib/i18n-context";

const RULES_AREA = "flex flex-col gap-4";
const RULES_PANEL = "py-1";
const RULE_ROW = "grid gap-2.5 py-3";
const RULE_HEAD = "flex flex-wrap items-start justify-between gap-3";

export function RuleRowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <Panel className={RULES_PANEL}>
      <ul aria-hidden className="divide-y" data-slot="rule-rows-skeleton">
        {Array.from({ length: rows }, (_, index) => (
          <li key={index} className={RULE_ROW}>
            <div className={RULE_HEAD}>
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Skeleton className="size-8 shrink-0 rounded-lg" />
                <Skeleton className={index % 2 ? "h-5 w-32" : "h-5 w-48"} />
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
              <div className="flex gap-2">
                <Skeleton className="h-10 w-20 rounded-control" />
                <Skeleton className="h-10 w-20 rounded-control" />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Skeleton className="h-6 w-28 rounded-full" />
              <Skeleton className="h-6 w-36 rounded-full" />
              <Skeleton className="h-6 w-24 rounded-full" />
            </div>
            <Skeleton className="h-3 w-40" />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function RuleRow({
  rule,
  busy,
  renewing = false,
  onRevoke,
  onRenew,
  onDecide,
}: {
  rule: ApprovalRule;
  busy: boolean;
  renewing?: boolean;
  onRevoke(rule: ApprovalRule): void;
  onRenew(rule: ApprovalRule): void;
  onDecide(rule: ApprovalRule, accept: boolean): void;
}) {
  const { t, tn, dateTime } = useI18n();
  const name = ruleName(rule, t);
  const dates = ruleDates(rule);
  const active = rule.state === "active";
  const expired = active && rule.expired;
  return (
    <li
      className={RULE_ROW}
      data-testid={`settings-rule-${rule.state}`}
      data-rule-state={rule.state}
      data-rule-expired={expired ? "true" : undefined}
    >
      <div className={RULE_HEAD}>
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <IconTile>
            <BookOpenCheck />
          </IconTile>
          <SectionHeading className="min-w-0 [overflow-wrap:anywhere]">{name}</SectionHeading>
          <span className="shrink-0" data-testid="settings-rule-state">
            <Pill tone={expired ? "warning" : active ? "success" : "neutral"}>
              {t(expired ? "rules.expired" : active ? "rules.active" : "rules.offered")}
            </Pill>
          </span>
        </div>
        {active ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant={expired ? "default" : "outline"}
              size="sm"
              pending={renewing}
              disabled={busy}
              aria-label={t("rules.renewItem", { rule: name })}
              onClick={() => onRenew(rule)}
              data-testid="settings-rule-renew"
            >
              {t("rules.renew")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              aria-label={t("rules.revokeItem", { rule: name })}
              onClick={() => onRevoke(rule)}
              data-testid="settings-rule-revoke"
            >
              {t("rules.revoke")}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onDecide(rule, true)}
              data-testid="settings-rule-save"
            >
              {t("rules.save")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => onDecide(rule, false)}
              data-testid="settings-rule-skip"
            >
              {t("rules.skip")}
            </Button>
          </div>
        )}
      </div>
      <RuleFacts rule={rule} testId="settings-rule" />
      <p className="text-xs text-muted-foreground" data-testid="settings-rule-meta">
        {[
          active
            ? dates.lastUsed
              ? t("rules.lastUsed", { date: dateTime(dates.lastUsed) })
              : t("rules.neverUsed")
            : t("rules.offeredAt", { date: dateTime(dates.created) }),
          active && rule.use_count > 0 ? tn("rules.useCount", rule.use_count) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </li>
  );
}

export function RulesArea({ workspace }: { workspace?: ReactNode }) {
  const { t, dateTime } = useI18n();
  const client = useQueryClient();
  const rules = useQuery({
    queryKey: APPROVAL_RULES_KEY,
    queryFn: listApprovalRules,
    retry: false,
  });
  const revokingConfirm = useConfirmTarget<ApprovalRule>();
  const revoking = revokingConfirm.target;
  const names = useConnectorNames();
  const refresh = () => client.invalidateQueries({ queryKey: APPROVAL_RULES_KEY });
  const revoke = useMutation({
    mutationFn: (rule: ApprovalRule) => revokeApprovalRule(rule.id),
    onSuccess: (_result, rule) => {
      toast.success(t("rules.revoked", { rule: ruleName(rule, t) }));
      revokingConfirm.close();
    },
    onError: (error) => {
      revokingConfirm.close();
      reportFailure(t("rules.revokeFailed"), error);
    },
    onSettled: refresh,
  });
  const renew = useMutation({
    mutationFn: (rule: ApprovalRule) => renewApprovalRule(rule.id),
    onSuccess: (renewed, rule) =>
      toast.success(
        renewed.expires_at
          ? t("rules.renewedUntil", { rule: ruleName(rule, t), date: dateTime(renewed.expires_at) })
          : t("rules.renewed", { rule: ruleName(rule, t) }),
      ),
    onError: (error) => reportFailure(t("rules.renewFailed"), error),
    onSettled: refresh,
  });
  const decide = useMutation({
    mutationFn: ({ rule, accept }: { rule: ApprovalRule; accept: boolean }) =>
      accept ? acceptApprovalRule(rule.id) : dismissApprovalRule(rule.id),
    onSuccess: (_result, { accept }) => toast.success(t(accept ? "rules.saved" : "rules.skipped")),
    onError: (error) => reportFailure(t("rules.decideFailed"), error),
    onSettled: refresh,
  });
  if (rules.isError)
    return (
      <div className={RULES_AREA} data-testid="settings-area-rules">
        <AskFirstSwitch workspaceLink={workspace !== undefined} />
        {workspace}
        <ErrorNotice
          testId="settings-rules-load-failed"
          kind="rulesNotLoaded"
          title={t("rules.loadFailed")}
          body={t("setup.loadFailedBody")}
          primary={{ label: t("pattern.retry"), onClick: () => void rules.refetch() }}
          rows={errorRows(rules.error, t)}
        />
      </div>
    );
  if (!rules.data)
    return (
      <div className={RULES_AREA} data-testid="settings-area-rules">
        <AskFirstSwitch workspaceLink={workspace !== undefined} />
        <DataState
          state="loading"
          line={t("platform.inProgress")}
          testId="settings-rules-loading"
          skeleton={<RuleRowsSkeleton />}
        />
      </div>
    );
  const { active, offered } = splitRules(
    rules.data.map((rule) => namedConnector(rule, (id) => names.get(id))),
  );
  const busy = revoke.isPending || decide.isPending || renew.isPending;
  return (
    <div className={RULES_AREA} data-testid="settings-area-rules">
      <AskFirstSwitch workspaceLink={workspace !== undefined} />
      <section className="flex flex-col gap-3" data-testid="settings-your-rules">
        <SectionHeading>{t("approvalSettings.rules.title")}</SectionHeading>
        <p className="text-sm text-muted-foreground">{t("approvalSettings.rules.hint")}</p>
        {workspace ?? (
          <p className="text-sm text-muted-foreground" data-testid="settings-rules-admin-only">
            {t("approvalSettings.rules.adminOnly")}
          </p>
        )}
        {active.length + offered.length === 0 ? (
          workspace ? null : (
            <div data-testid="settings-rules-empty">
              <EmptyState
                icon={BookOpenCheck}
                title={t("rules.empty")}
                text={t("rules.emptyText")}
              />
            </div>
          )
        ) : (
          <>
            <SectionSubheading>{t("approvalSettings.offered.title")}</SectionSubheading>
            <Panel className={RULES_PANEL}>
              <ul className="divide-y" data-testid="settings-rules-list">
                {[...offered, ...active].map((rule) => (
                  <RuleRow
                    key={rule.id}
                    rule={rule}
                    busy={busy}
                    renewing={renew.isPending && renew.variables?.id === rule.id}
                    onRevoke={revokingConfirm.ask}
                    onRenew={(target) => renew.mutate(target)}
                    onDecide={(target, accept) => decide.mutate({ rule: target, accept })}
                  />
                ))}
              </ul>
            </Panel>
          </>
        )}
      </section>
      <ConfirmDialog
        {...revokingConfirm.dialog()}
        object={t("rules.revokeObject", { rule: revoking ? ruleName(revoking, t) : "" })}
        verb={t("rules.revokeVerb")}
        consequence={t("rules.revokeBody")}
        confirmLabel={t("rules.revoke")}
        destructive
        pending={revoke.isPending}
        onConfirm={() => {
          if (revoking) revoke.mutate(revoking);
        }}
        testId="settings-rule-revoke-confirm"
      />
    </div>
  );
}
