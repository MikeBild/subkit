import { formatBytes } from "@shared/file-kinds.ts";
import { useQuery } from "@tanstack/react-query";
import { ToolApprovalCard } from "@ui/organisms/tool-approval-card";
import { Clock, KeyRound, Laptop, Wrench } from "lucide-react";
import { Fragment, useState } from "react";
import { listDevices } from "@/api/devices";
import { contextualHref } from "@/app/installation-context";
import { Button, ContextHelp } from "@/components/cockpit/patterns";
import { PaymentApprovalFor } from "@/features/vault";
import {
  ChangeReview,
  ChangeReviewActions,
  chatApprovalOutput,
  FinalRunCard,
  promptReviewChanges,
  useChangeReview,
} from "@/features/workflows";
import { formatDateTime, LOCALE_TAGS } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { hideTechnicalIdentifiers } from "@/lib/presentation";
import { useNow } from "@/lib/use-now";
import {
  approvalLineParts,
  type ChatApproval,
  type ChatApprovalOptions,
  markedParts,
} from "../model/approval";
import type { DecisionFailure } from "../model/decision-failure";
import { deviceApprovalRows, deviceLabelOf } from "../model/device-approval";
import type { ExpiredRequest } from "../model/expired-request";
import { actionFacts } from "../model/policy";
import { DecisionFailureNotice } from "./decision-failure-notice";
import { ChatExpiredRequestCard } from "./expired-request-card";
import { ApprovalBinding, AskReason } from "./policy";

export function ChatApprovalCard({
  approval,
  busy,
  locked = false,
  error,
  onDecision,
  testId,
  conversationId,
  onAskAgain,
}: {
  approval: ChatApproval;
  busy: boolean;
  locked?: boolean;
  error: DecisionFailure | false;
  onDecision: (id: string, approved: boolean, options?: ChatApprovalOptions) => void;
  testId: string;
  conversationId?: string;
  onAskAgain?: ((request: ExpiredRequest) => void) | undefined;
}) {
  const { t, tn, locale } = useI18n();
  const [paymentOpen, setPaymentOpen] = useState(false);
  const paymentId = approval.paymentId;
  const reviewable = approval.savesInactiveWorkflow && Boolean(conversationId);
  const deadline = Date.parse(approval.expiresAt);
  const now = useNow();
  const expired = !Number.isFinite(deadline) || deadline <= now;
  const device = approval.device;
  const devices = useQuery({
    queryKey: ["devices", "own"],
    queryFn: () => listDevices("own"),
    enabled: Boolean(device),
    retry: false,
  });
  const readable = (value: string) =>
    hideTechnicalIdentifiers(value, t("tool.referenceHiddenInline"));
  const title = t(
    device
      ? "chat.device.title"
      : approval.oauth
        ? "chat.reauth.title"
        : approval.heldWrites
          ? "chat.heldWrites.title"
          : approval.singleRun
            ? "chat.singleRun.title"
            : approval.savesInactiveWorkflow
              ? "chat.decision.saveTitle"
              : approval.kind === "external_write"
                ? "chat.externalWrite.title"
                : "chat.decision.title",
  );
  const transferBytes = approval.transferBytes;
  const line = [
    ...approvalLineParts(approval, t, readable),
    ...(transferBytes
      ? markedParts(
          (mark) =>
            ` ${t("chat.decision.transferSize", {
              size: mark(formatBytes(transferBytes, LOCALE_TAGS[locale])),
            })}`,
        ).map((part) => ({ ...part, id: `size-${part.id}` }))
      : []),
  ];
  const binding = approval.binding;
  const rows = device
    ? deviceApprovalRows(device, deviceLabelOf(devices.data, device.device_id), t, testId)
    : binding
      ? actionFacts(binding.action, t, tn).map(
          (fact) =>
            [fact.label, fact.value, `${testId}-binding-${fact.id}`] as [string, string, string],
        )
      : [];
  const details = approval.description ?? (approval.singleRun ? approval.question : null);
  const pending = !approval.decidedByOthers && !expired && !busy;
  const changes = approval.changes ?? [];
  const changeReview = useChangeReview({ total: changes.length, digestRequired: false });
  const acceptChanges = (followUp?: string) =>
    onDecision(approval.id, true, {
      output: chatApprovalOutput(changeReview.selection, changes.length),
      ...(followUp ? { followUp } : {}),
    });
  const deadlineNote = (
    <>
      <Clock aria-hidden="true" className="size-3.5 shrink-0" />
      <span aria-live="polite" data-testid={`${testId}-deadline`}>
        {expired
          ? t("chat.decision.expired")
          : `${t("chat.decision.validUntil")} ${formatDateTime(locale, approval.expiresAt)}`}
      </span>
    </>
  );
  if (expired && onAskAgain && !device && !approval.decidedByOthers)
    return (
      <ChatExpiredRequestCard
        request={{ question: approval.question.trim() || null }}
        busy={busy || locked}
        onAskAgain={onAskAgain}
        testId={`${testId}-ask-again`}
      />
    );
  if (reviewable && conversationId && !approval.decidedByOthers)
    return (
      <FinalRunCard
        key={`${conversationId}:${approval.id}`}
        conversationId={conversationId}
        elicitationId={approval.id}
        active={!expired}
        locked={locked || busy}
        title={title}
        footnote={deadlineNote}
        notes={{
          modelUnchecked: approval.modelUnchecked === true,
          judgeGap: approval.judgeGap === true,
          scrapeFindings: approval.scrapeFindings ?? [],
        }}
        onDecline={() => onDecision(approval.id, false)}
        testId={testId}
      />
    );
  return (
    <>
      <ToolApprovalCard
        testId={testId}
        icon={device ? Laptop : approval.oauth ? KeyRound : Wrench}
        title={
          <>
            {title}
            {details ? (
              <ContextHelp label={t("chat.decision.details")} testId={`${testId}-details`}>
                {readable(details)}
              </ContextHelp>
            ) : null}
          </>
        }
        rows={rows}
        quote={binding?.because ?? undefined}
        busy={busy}
        approveDisabled={
          locked || expired || (approval.oauth === "complete" && !approval.authorizationUrl)
        }
        declineDisabled={locked || expired}
        showPending={pending}
        onDecision={(allow) =>
          allow && paymentId ? setPaymentOpen(true) : onDecision(approval.id, allow)
        }
        labels={{
          approve: t(
            busy
              ? "chat.decision.processing"
              : paymentId
                ? "vault.payment.approve"
                : approval.oauth
                  ? approval.oauth === "start"
                    ? "chat.oauth.start"
                    : "chat.oauth.check"
                  : approval.singleRun
                    ? "chat.singleRun.confirm"
                    : approval.savesInactiveWorkflow
                      ? reviewable
                        ? "reviewWorkflow.open"
                        : "chat.decision.save"
                      : "chat.approval.approve",
          ),
          decline: t("chat.approval.decline"),
          pending: t("chat.decision.pending"),
        }}
        actions={
          approval.decidedByOthers ? (
            <p
              className="text-sm text-muted-foreground"
              data-testid={`${testId}-decided-by-others`}
            >
              {t("chat.taskRun.decidedByOthers")}
            </p>
          ) : changes.length > 0 ? (
            <>
              <ChangeReviewActions
                review={changeReview}
                busy={busy}
                blocked={expired}
                onAccept={() => acceptChanges()}
                onAcceptAndSave={() => acceptChanges(t("changeReview.savePrompt"))}
                testId={testId}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy || locked || expired}
                onClick={() => onDecision(approval.id, false)}
                data-testid={`${testId}-decline`}
              >
                {t("chat.approval.decline")}
              </Button>
            </>
          ) : undefined
        }
        footnote={
          <>
            <Clock aria-hidden="true" className="size-3.5 shrink-0" />
            <span aria-live="polite" data-testid={`${testId}-deadline`}>
              {expired
                ? t(device ? "chat.device.nothingChanged" : "chat.decision.expired")
                : `${t("chat.decision.validUntil")} ${formatDateTime(locale, approval.expiresAt)}`}
            </span>
            {binding && !expired ? (
              <>
                <span aria-hidden="true">·</span>
                <span data-testid={`${testId}-scope-note`}>{t("chat.policy.scopeNote")}</span>
              </>
            ) : null}
          </>
        }
      >
        {binding || device ? null : (
          <p className="text-sm [overflow-wrap:anywhere]" data-testid={`${testId}-line`}>
            {line.map((part) =>
              part.strong ? (
                <strong key={part.id} className="font-semibold">
                  {part.text}
                </strong>
              ) : (
                <Fragment key={part.id}>{part.text}</Fragment>
              ),
            )}
          </p>
        )}
        {approval.deviceAsk && !expired ? (
          <AskReason {...approval.deviceAsk} testId={testId} />
        ) : null}
        {binding ? <ApprovalBinding binding={binding} testId={testId} /> : null}
        {changes.length > 0 ? (
          <ChangeReview
            changes={promptReviewChanges(changes)}
            review={changeReview}
            disabled={busy || locked || expired}
            testId={`${testId}-changes`}
          />
        ) : null}
        {approval.authorizationUrl && !expired && (
          <Button asChild variant="outline" className="w-fit">
            <a
              href={contextualHref(approval.authorizationUrl)}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={`${testId}-sign-in`}
            >
              {t("chat.oauth.signIn")}
            </a>
          </Button>
        )}
        {approval.subjects && approval.subjects.length > 0 && (
          <ul
            className="flex list-disc flex-col gap-0.5 pl-5 text-sm"
            data-testid={`${testId}-subjects`}
          >
            {approval.subjects.map((subject) => (
              <li key={subject}>{readable(subject)}</li>
            ))}
          </ul>
        )}
        {approval.externalTool?.server_claim && (
          <p className="text-sm text-muted-foreground" data-testid={`${testId}-server-claim`}>
            {t("chat.decision.serverClaim", {
              claim: readable(approval.externalTool.server_claim),
            })}
          </p>
        )}
        {error && <DecisionFailureNotice failure={error} testId={`${testId}-error`} />}
      </ToolApprovalCard>
      {paymentId && paymentOpen ? (
        <PaymentApprovalFor id={paymentId} onClose={() => setPaymentOpen(false)} />
      ) : null}
    </>
  );
}
