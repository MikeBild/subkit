import { useQueryClient } from "@tanstack/react-query";
import { ToolApprovalCard } from "@ui/organisms/tool-approval-card";
import { Play, Save, Wrench } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import { contextualHref } from "@/app/installation-context";
import { absolute, runHref } from "@/app/links";
import { Button } from "@/components/cockpit/patterns";
import { usePairVisibility } from "@/features/operations";
import {
  workflowReviewBlockedKey,
  workflowReviewFailure,
} from "@/features/workflows/api/workflow-review";
import {
  type FinalRunChoice,
  type FinalRunReceipt,
  type FinalRunState,
  finalRunActions,
  finalRunConfirmedBy,
  finalRunMain,
  finalRunOptions,
  finalRunOutcome,
  sameEffects,
} from "@/features/workflows/model/final-run";
import { formatWeeklyWorkflowReviewSchedule } from "@/features/workflows/model/workflow-review-schedule";
import { useI18n } from "@/lib/i18n-context";

const BLOCK_KEYS = {
  connector_missing: "finalRun.block.connector_missing",
  connector_without_sign_in: "finalRun.block.connector_without_sign_in",
  connector_needs_sign_in_again: "finalRun.block.connector_needs_sign_in_again",
  connector_switched_off: "finalRun.block.connector_switched_off",
} as const;

export interface FinalRunNotes {
  modelUnchecked: boolean;
  judgeGap: boolean;
  scrapeFindings?: Array<{ target_url: string; message: string }>;
}

/** A fixed title, or one that follows the main click once the receipt is known (null before). */
export type FinalRunTitle = ReactNode | ((main: FinalRunChoice | null) => ReactNode);

const NO_NOTES: FinalRunNotes = { modelUnchecked: false, judgeGap: false };

export function FinalRunCardView({
  receipt,
  state,
  choice,
  message,
  locked = false,
  title,
  footnote,
  notes = NO_NOTES,
  onAct,
  onDecline,
  onRetry,
  testId,
}: {
  receipt: FinalRunReceipt | null;
  state: FinalRunState;
  choice: FinalRunChoice | null;
  message?: string | undefined;
  locked?: boolean;
  title: FinalRunTitle;
  footnote?: ReactNode;
  notes?: FinalRunNotes;
  onAct: (choice: FinalRunChoice) => void;
  onDecline: () => void;
  onRetry: () => void;
  testId: string;
}) {
  const { t, tn, locale } = useI18n();
  const options = receipt ? finalRunOptions(receipt) : null;
  const outcome = state === "done" && receipt ? finalRunOutcome(receipt) : null;
  const acting = state === "acting";
  const disabled = locked || (state !== "ready" && state !== "changed");
  const environmentLabel = (environment: "dev" | "prod") =>
    t(environment === "prod" ? "run.environment.prod" : "run.environment.dev");
  const schedule = receipt?.suggested_actions.schedule ?? null;
  const promotions = receipt?.public_connectors_to_promote ?? [];
  const blockReason = options?.prodBlocks[0];
  const outcomeLine = outcome
    ? outcome.kind === "saved"
      ? t("finalRun.savedOnly")
      : outcome.kind === "pair"
        ? t("finalRun.pair")
        : outcome.kind === "on"
          ? t("finalRun.done", { environment: environmentLabel(outcome.environment) })
          : outcome.kind === "run_blocked"
            ? t("finalRun.runBlocked", { environment: environmentLabel(outcome.environment) })
            : t("finalRun.doneRun", { environment: environmentLabel(outcome.environment) })
    : null;
  const confirmedBy = state === "done" && receipt ? finalRunConfirmedBy(receipt) : null;
  const confirmedLine = confirmedBy
    ? confirmedBy.kind === "rule"
      ? t("finalRun.confirmedByRule", { name: confirmedBy.name })
      : t("finalRun.confirmedTyped")
    : null;
  const main = finalRunMain(options);
  const mainLabel =
    main === "run"
      ? t("finalRun.runNow")
      : t(options?.environment === "dev" ? "finalRun.turnOnDev" : "finalRun.turnOnProd");
  const actions =
    state === "done" ? (
      outcome?.kind === "running" && outcome.executionId ? (
        <a
          className="text-sm underline underline-offset-4"
          href={contextualHref(absolute(runHref(outcome.executionId)))}
          data-testid={`${testId}-run`}
        >
          {t("chat.liveTest.openRun")}
        </a>
      ) : (
        // A non-null node: the card's default pending decisions never render after a decision.
        false
      )
    ) : state === "error" ? (
      <>
        <Button size="sm" onClick={onRetry} data-testid={`${testId}-retry`}>
          {t("finalRun.retry")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={locked}
          onClick={onDecline}
          data-testid={`${testId}-decline`}
        >
          {t("chat.approval.decline")}
        </Button>
      </>
    ) : (
      <>
        <Button
          size="sm"
          disabled={disabled || !options?.canTurnOn}
          onClick={() => onAct(main)}
          data-testid={`${testId}-run-now`}
        >
          {main === "run" ? <Play aria-hidden="true" className="size-4" /> : null}
          {acting && choice === main ? t("finalRun.acting") : mainLabel}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          onClick={() => onAct("save")}
          data-testid={`${testId}-save-only`}
        >
          <Save aria-hidden="true" className="size-4" />
          {t("finalRun.saveOnly")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={locked || acting}
          onClick={onDecline}
          data-testid={`${testId}-decline`}
        >
          {t("finalRun.notNow")}
        </Button>
      </>
    );
  return (
    <ToolApprovalCard
      testId={testId}
      icon={Wrench}
      title={typeof title === "function" ? title(receipt ? main : null) : title}
      status={state === "done" ? "allowed" : "pending"}
      onDecision={(allow) => {
        if (state === "done") return;
        if (allow) onAct("run");
        else onDecline();
      }}
      actions={actions}
      footnote={footnote}
      rows={
        receipt && state !== "done"
          ? [
              [
                t("finalRun.environment"),
                options?.environment ? environmentLabel(options.environment) : "–",
                `${testId}-environment`,
              ],
            ]
          : []
      }
    >
      <div className="flex flex-col gap-3 text-sm" data-testid={`${testId}-final-run`}>
        <p
          role="status"
          aria-live="polite"
          className="text-muted-foreground"
          data-testid={`${testId}-state`}
          data-state={state}
        >
          {state === "preparing"
            ? t("finalRun.preparing")
            : state === "acting"
              ? t("finalRun.acting")
              : (outcomeLine ?? "")}
        </p>
        {confirmedLine ? (
          <p className="text-muted-foreground" data-testid={`${testId}-confirmed-by`}>
            {confirmedLine}
          </p>
        ) : null}
        {receipt && state !== "done" ? (
          <>
            {receipt.effects.length > 0 ? (
              <div className="flex flex-col gap-1">
                <span className="text-muted-foreground">{t("finalRun.effects")}</span>
                <ul className="flex flex-col gap-1" data-testid={`${testId}-effects`}>
                  {receipt.effects.map((effect) => (
                    <li key={effect.step_id} className="break-words">
                      {effect.connector_slug
                        ? `@${effect.connector_slug}`
                        : (effect.connector_name ?? t("finalRun.connectorFallback"))}{" "}
                      ·{" "}
                      {t(
                        effect.effect === "read"
                          ? "finalRun.reads"
                          : effect.effect === "write"
                            ? "finalRun.writes"
                            : "finalRun.unknownEffect",
                      )}
                      {effect.target ? ` · ${effect.target}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {promotions.length > 0 && options?.environment === "prod" ? (
              <p data-testid={`${testId}-promotes`}>
                {tn("finalRun.promotes", promotions.length, {
                  names: promotions.map((connector) => connector.display_name).join(", "),
                })}
              </p>
            ) : null}
            {schedule ? (
              <p data-testid={`${testId}-schedule`}>
                {t("finalRun.schedule", {
                  when: formatWeeklyWorkflowReviewSchedule(schedule.cron, locale) ?? schedule.cron,
                })}
              </p>
            ) : null}
            <p className="text-muted-foreground" data-testid={`${testId}-first-run`}>
              {t(receipt.run_input_available ? "finalRun.firstRun" : "finalRun.noRunInput")}
            </p>
            {(receipt.scrape_findings ?? notes.scrapeFindings)?.map((finding) => (
              <p role="note" className="break-words" key={finding.target_url}>
                {finding.target_url}: {finding.message}
              </p>
            ))}
            {notes.modelUnchecked ? (
              <p role="note" data-testid={`${testId}-model-trust`}>
                {t("finalRun.modelUnchecked")}
              </p>
            ) : null}
            {notes.judgeGap ? (
              <p role="note" data-testid={`${testId}-judge-gap`}>
                {t("finalRun.judgeGap")}
              </p>
            ) : null}
            {blockReason && options?.environment !== "prod" ? (
              <div
                role="note"
                className="rounded-lg border border-border bg-muted/40 p-3"
                data-testid={`${testId}-prod-blocked`}
              >
                <p>{t("finalRun.prodBlocked")}</p>
                <p data-testid={`${testId}-prod-blocked-reason`}>
                  {t(BLOCK_KEYS[blockReason.code], {
                    name: blockReason.connector_name ?? t("finalRun.connectorFallback"),
                  })}
                </p>
                <p className="mt-1 text-muted-foreground">{t("finalRun.prodBlockedFix")}</p>
              </div>
            ) : null}
          </>
        ) : null}
        {message ? (
          <p role="alert" className="text-destructive" data-testid={`${testId}-error`}>
            {message}
          </p>
        ) : null}
      </div>
    </ToolApprovalCard>
  );
}

export function FinalRunCard({
  conversationId,
  elicitationId,
  active,
  locked = false,
  title,
  footnote,
  notes,
  onDecline,
  testId,
}: {
  conversationId: string;
  elicitationId: string;
  active: boolean;
  locked?: boolean;
  title: FinalRunTitle;
  footnote?: ReactNode;
  notes?: FinalRunNotes;
  onDecline: () => void;
  testId: string;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const pair = usePairVisibility(active).hints;
  const [receipt, setReceipt] = useState<FinalRunReceipt | null>(null);
  const [state, setState] = useState<FinalRunState>("preparing");
  const [choice, setChoice] = useState<FinalRunChoice | null>(null);
  const [message, setMessage] = useState<string>();
  const started = useRef(false);
  const busy = useRef(false);
  const failure = useCallback(
    (error: unknown, finalizing: boolean) => {
      const kind = workflowReviewFailure(error, finalizing);
      if (kind === "stale") {
        setState("changed");
        setMessage(t("finalRun.changed"));
        return;
      }
      const blocked = workflowReviewBlockedKey(error);
      setState("error");
      const reason = blocked
        ? t(blocked)
        : t(
            error instanceof ApiError && error.code === "run_input_unavailable"
              ? "finalRun.failure.run_input_unavailable"
              : "finalRun.failure.unknown",
          );
      setMessage(`${t("finalRun.failed")} ${reason}`);
    },
    [t],
  );
  const prepare = useCallback(
    (actions: Partial<FinalRunReceipt["actions"]> = {}) =>
      apiCall("post", "/v1/conversations/{id}/workflow-reviews", {
        path: { id: conversationId },
        body: { elicitation_id: elicitationId, ...actions },
        limits: { timeoutMs: 30_000 },
      }),
    [conversationId, elicitationId],
  );
  const load = useCallback(async () => {
    setState("preparing");
    setMessage(undefined);
    try {
      setReceipt(await prepare());
      setState("ready");
    } catch (error) {
      failure(error, false);
    }
  }, [failure, prepare]);
  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    void load();
  }, [active, load]);
  const act = async (next: FinalRunChoice) => {
    if (!receipt || busy.current || (state !== "ready" && state !== "changed")) return;
    busy.current = true;
    setChoice(next);
    setState("acting");
    setMessage(undefined);
    try {
      let reviewed = receipt;
      if (next !== "save") {
        reviewed = await prepare(finalRunActions(receipt, pair));
        if (!sameEffects(receipt, reviewed)) {
          setReceipt(reviewed);
          setState("changed");
          setMessage(t("finalRun.changed"));
          return;
        }
      }
      const done = await apiCall(
        "post",
        "/v1/conversations/{id}/workflow-reviews/{receipt_id}/finalize",
        {
          path: { id: conversationId, receipt_id: reviewed.receipt_id },
          body: {
            expected_snapshot_digest: reviewed.snapshot_digest,
            approval_source: "click",
            ...(next === "save" ? { save_only: true } : {}),
            ...(next === "run" ? { start_run: true } : {}),
          },
          limits: { timeoutMs: 30_000 },
        },
      );
      setReceipt(done);
      setState("done");
      await Promise.all(
        [["conversation", conversationId], ["conversations"], ["decisions"], ["workflows"]].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      );
    } catch (error) {
      failure(error, true);
    } finally {
      busy.current = false;
    }
  };
  return (
    <FinalRunCardView
      receipt={receipt}
      state={state}
      choice={choice}
      message={message}
      locked={locked || !active}
      title={title}
      footnote={footnote}
      {...(notes ? { notes } : {})}
      onAct={(next) => void act(next)}
      onDecline={onDecline}
      onRetry={() => void load()}
      testId={testId}
    />
  );
}
