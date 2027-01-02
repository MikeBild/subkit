import { attentionEntries as entriesOf, sameEntry } from "@shared/attention-entries.ts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { Button } from "@ui/atoms/button";
import { EmptyState } from "@ui/molecules/empty-state";
import { Collection, type CollectionEntry } from "@ui/organisms/collection";
import { CollectionPage } from "@ui/templates/collection-page";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import {
  approvePatchCandidate,
  approveSkillCandidate,
  rejectPatchCandidate,
  rejectSkillCandidate,
} from "@/api/decisions";
import { listIntakeClips, setIntakeClipState } from "@/api/intake";
import {
  absolute,
  auditHref,
  chatNewHref,
  recordHref,
  reviewFromUrl,
  reviewSearch,
  routerTarget,
  workflowHref,
} from "@/app/links";
import { useSession } from "@/app/session";
import { hideAttentionEntry, restoreAttentionEntry, useAttention } from "@/app/use-attention";
import { useReviewDecisions } from "@/app/use-decisions";
import { ActionButton, DataState, RecordSheet, SummaryLine } from "@/components/cockpit/patterns";
import { Page } from "@/components/cockpit/patterns/page";
import { useUrlCollection } from "@/components/cockpit/use-url-collection";
import { ForbiddenState } from "@/components/failure-state";
import { TaskNeedsYou } from "@/features/chat";
import type { DecisionItem } from "@/features/decisions";
import { DecisionCard, DecisionCardSkeleton, InboundHookReviewCard } from "@/features/decisions";
import {
  answerConversation,
  attentionInboxItem,
  attentionKey,
  canShowTomorrow,
  clipInboxItems,
  INBOX_KIND_ICON,
  type InboxItem,
  inboxConfig,
  snoozedInboxItem,
  sortByUrgency,
  tomorrowMorning,
} from "@/features/inbox";
import { IntakeNoteDialog, useIntakeCategories } from "@/features/knowledge";
import {
  type AttentionAction,
  type AttentionItem,
  actionLabelKey,
  attentionDetail,
  attentionEntries,
  attentionRow,
  dismissAttention,
  entryActions,
  opensReviewSheet,
  type ReviewAccess,
  reviewForward,
  reviewSettles,
  reviewTarget,
  type SnoozedAttentionItem,
  snoozeAttention,
  unsnoozeAttention,
  vaultAttentionFacts,
} from "@/features/overview";
import { approveAcceptedOperations, ScheduleReviewCard } from "@/features/workflows";
import { reportFailure } from "@/lib/action-failure";
import { formatDate, type TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { EngineWording } from "@/lib/machine-label";

export const INBOX_CLIPS_KEY = ["intake", "clips", "inbox"] as const;

export function InboxPage({ permissions }: { permissions: readonly string[] }) {
  const sheet = useReviewSheet();
  const review = sheet.id ? <InboxReview permissions={permissions} sheet={sheet} /> : null;
  if (!permissions.includes("intake:read") && !permissions.includes("execution:read"))
    return (
      <>
        <ForbiddenState />
        {review}
      </>
    );
  return (
    <>
      <Inbox permissions={permissions} onReview={sheet.open} />
      {review}
    </>
  );
}

function AddInboxNote({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const categories = useIntakeCategories();
  return (
    <IntakeNoteDialog
      categories={categories.values}
      initialCategory={categories.fallback}
      open={open}
      onOpenChange={onOpenChange}
      onCreated={() => onOpenChange(false)}
    />
  );
}

function Inbox({
  permissions,
  onReview,
}: {
  permissions: readonly string[];
  onReview: (review: string) => void;
}) {
  const { t, dateTime, locale } = useI18n();
  const navigate = useNavigate();
  const client = useQueryClient();
  const attention = useAttention(permissions);
  const canClips = permissions.includes("intake:read");
  const clips = useQuery({
    queryKey: INBOX_CLIPS_KEY,
    enabled: canClips,
    queryFn: () => listIntakeClips(),
  });
  const canWrite = canClips && permissions.includes("intake:write");
  const [adding, setAdding] = useState(false);
  const [archive, setArchive] = useState(false);
  const [answering, setAnswering] = useState<{ conversationId: string; title: string } | null>(
    null,
  );
  const archived = useQuery({
    queryKey: [...INBOX_CLIPS_KEY, "archive"],
    enabled: canClips && archive,
    queryFn: () => listIntakeClips({ state: "discarded" }),
  });
  const now = useMemo(() => new Date(), []);
  const config = useMemo(() => inboxConfig(t, now), [t, now]);
  const items = useMemo(() => {
    const open = attentionEntries(attention.query.data?.items ?? [], attention.hidden).filter(
      (item) => item.reason !== "intake_collected",
    );
    const fromAttention = open.map((item) =>
      attentionInboxItem(item, t, now.getTime(), (value) => formatDate(locale, value)),
    );
    const fromClips = clipInboxItems(clips.data?.items ?? [], {
      t,
      href: (ids) => chatNewHref({ intakeItemIds: ids }),
      entryHref: (id) => recordHref("intake", id),
    });
    if (archive)
      return [
        ...entriesOf(attention.query.data?.snoozed ?? []).map((item) =>
          snoozedInboxItem(item, t, now.getTime(), dateTime),
        ),
        ...(archived.data?.items ?? []).map(
          (clip): InboxItem => ({
            id: `archive:${clip.id}`,
            kind: clip.category === "support" ? "support" : "collected",
            title: clip.title,
            at: clip.updated_at,
            action: { label: t("ibx.open"), href: recordHref("intake", clip.id) },
            source: { type: "clips", clips: [clip] },
          }),
        ),
      ];
    return sortByUrgency([...fromAttention, ...fromClips]);
  }, [
    attention.query.data,
    attention.hidden,
    clips.data,
    archived.data,
    archive,
    dateTime,
    t,
    now,
    locale,
  ]);
  const model = useUrlCollection(items, config);
  const openBehind = (item: AttentionItem) => sameEntry(attention.query.data?.items ?? [], item);
  const settle = async (
    selected: readonly InboxItem[],
    change: (item: InboxItem) => Promise<unknown>,
    copy: { done: TranslationKey; failed: TranslationKey },
  ) => {
    const results = await Promise.allSettled(
      selected.map(async (item) => {
        const listed = item.source.type === "attention" ? openBehind(item.source.item) : [];
        for (const entry of listed) hideAttentionEntry(entry);
        try {
          await change(item);
        } catch (error) {
          for (const entry of listed) restoreAttentionEntry(entry.id);
          throw error;
        }
      }),
    );
    await Promise.all(
      [INBOX_CLIPS_KEY, ["attention"]].map((queryKey) => client.invalidateQueries({ queryKey })),
    );
    const refused = results.find((result) => result.status === "rejected");
    const settled = results.filter((result) => result.status === "fulfilled").length;
    if (settled > 0) toast(t(copy.done, { count: settled }));
    if (refused) reportFailure(t(copy.failed), refused.reason);
  };
  const done = (selected: readonly InboxItem[]) =>
    settle(
      selected,
      (item) =>
        item.source.type === "clips"
          ? Promise.all(
              item.source.clips.map((clip) =>
                setIntakeClipState(clip.id, { state: "discarded", expected_version: clip.version }),
              ),
            )
          : item.source.type === "attention"
            ? Promise.all(
                openBehind(item.source.item).map((open) => dismissAttention(attentionKey(open))),
              )
            : Promise.resolve(),
      { done: "ibx.doneToast", failed: "ibx.doneFailed" },
    );
  const tomorrow = (selected: readonly InboxItem[]) => {
    const until = tomorrowMorning(new Date());
    return settle(
      selected,
      async (item) => {
        if (item.source.type === "attention")
          await Promise.all(
            openBehind(item.source.item).map((open) =>
              snoozeAttention({ attention_key: attentionKey(open), until }),
            ),
          );
      },
      { done: "ibx.laterToast", failed: "ibx.laterFailed" },
    );
  };
  const showAgain = async (item: SnoozedAttentionItem) => {
    try {
      const hidden = sameEntry(attention.query.data?.snoozed ?? [], item);
      await Promise.all(hidden.map((entry) => unsnoozeAttention(entry.attention_key)));
    } catch (error) {
      reportFailure(t("overview.snoozed.failed"), error);
    }
    await client.invalidateQueries({ queryKey: ["attention"] });
  };
  const go = (href: string) => void navigate(routerTarget(href));
  const act = (item: InboxItem) => {
    const asked = item.source.type === "attention" ? answerConversation(item.source.item) : null;
    if (asked) {
      setAnswering({ conversationId: asked, title: item.title });
      return;
    }
    const review = item.source.type === "attention" ? reviewOf(item.source.item) : null;
    if (review) onReview(review);
    else go(item.action?.href ?? "");
  };
  const entry = (item: InboxItem): CollectionEntry => ({
    title: item.title,
    sub: item.detail,
    subLayout: item.status ? "wrap" : "truncate",
    status: item.status,
    lead: INBOX_KIND_ICON[item.kind],
    meta: dateTime(item.at),
    action:
      item.source.type === "snoozed"
        ? {
            label: t("overview.snoozed.showAgain"),
            onAction: () => {
              if (item.source.type === "snoozed") void showAgain(item.source.item);
            },
          }
        : item.action
          ? { label: item.action.label, onAction: () => act(item) }
          : undefined,
    onOpen: item.action ? () => act(item) : undefined,
  });
  const failed = attention.query.isError && clips.isError;
  const loading =
    (attention.enabled && attention.query.isPending) ||
    (canClips && (archive ? archived.isPending : clips.isPending));
  return (
    <Page kind="workspace" scroll="page" testId="inbox-page" header={null}>
      <CollectionPage
        title={archive ? t("ibx.archive") : t("ibx.title")}
        count={loading ? undefined : items.length}
        primary={
          canClips || attention.enabled ? (
            <>
              <Button
                data-testid="inbox-archive-toggle"
                type="button"
                variant="outline"
                aria-pressed={archive}
                onClick={() => setArchive((current) => !current)}
              >
                {archive ? t("ibx.title") : t("ibx.archive")}
              </Button>
              {canWrite && !archive ? (
                <Button data-testid="inbox-add" type="button" onClick={() => setAdding(true)}>
                  {t("ibx.add")}
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        {failed ? (
          <EmptyState
            inline
            title={t("col.loadFailed")}
            action={
              <Button
                data-testid="inbox-retry"
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void attention.query.refetch();
                  void clips.refetch();
                }}
              >
                {t("col.retry")}
              </Button>
            }
          />
        ) : (
          <Collection
            model={model}
            entry={entry}
            views={false}
            loading={loading}
            skeleton={{ lead: "icon", action: true }}
            selectable={!archive}
            keyboard={!archive}
            onDone={(item) => void done([item])}
            bulkActions={[
              { id: "done", label: t("ibx.done"), onAction: (selected) => void done(selected) },
              {
                id: "tomorrow",
                label: t("ibx.tomorrow"),
                applies: canShowTomorrow,
                onAction: (selected) => void tomorrow(selected),
              },
            ]}
            footerExtra={t("ibx.archiveNote")}
            emptyAction={
              canWrite && !archive ? (
                <Button
                  data-testid="inbox-add-note"
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setAdding(true)}
                >
                  {t("ibx.addNote")}
                </Button>
              ) : null
            }
          />
        )}
      </CollectionPage>
      {canWrite ? <AddInboxNote open={adding} onOpenChange={setAdding} /> : null}
      <RecordSheet
        open={answering !== null}
        onOpenChange={(open) => !open && setAnswering(null)}
        title={answering?.title ?? t("ibx.kind.question")}
        titleTestId="inbox-answer-title"
        testId="inbox-answer"
        closeTestId="inbox-answer-close"
      >
        {answering ? (
          <TaskNeedsYou
            key={answering.conversationId}
            conversationId={answering.conversationId}
            onAnswered={() => setAnswering(null)}
          />
        ) : null}
      </RecordSheet>
    </Page>
  );
}

const NOT_APPLICABLE = new Set([
  "no_step_anchor",
  "step_not_found",
  "patch_not_applicable",
  "no_change",
  "workflow_missing",
  "invalid_proposal",
  "unsupported_step_kind",
]);

function decisionFailureKey(error: unknown): TranslationKey {
  if (error instanceof ApiError) {
    if (error.code === "review_changed") return "decisions.reviewChanged";
    if (NOT_APPLICABLE.has(error.code ?? "")) return "decisions.notApplicable";
  }
  return "decisions.decisionFailed";
}

function ReviewDetail({ item }: { item: AttentionItem }) {
  const { t, locale } = useI18n();
  const facts = vaultAttentionFacts(item, locale);
  if (facts)
    return (
      <span
        className="mt-1 block text-xs font-normal text-muted-foreground tabular-nums"
        data-testid="attention-vault-facts"
      >
        {facts}
      </span>
    );
  const detail = attentionDetail(item, t);
  if (!detail) return null;
  return detail.source === "engine" ? (
    <EngineWording text={detail.text} testId="attention-review-detail" />
  ) : (
    <span
      className="mt-1 block text-xs font-normal text-muted-foreground"
      data-testid="attention-review-detail"
    >
      {detail.text}
    </span>
  );
}

export interface ReviewSheetState {
  id: string | null;
  open(review: string): void;
  close(): void;
}

export function useReviewSheet(): ReviewSheetState {
  const router = useRouter();
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const to = (review: string | null) =>
    `${window.location.pathname}${reviewSearch(window.location.search, review)}${window.location.hash}`;
  return {
    id: reviewFromUrl(search),
    open: (review) => router.history.push(to(review)),
    close: () => router.history.replace(to(null)),
  };
}

export function reviewOf(item: AttentionItem): string | null {
  const { primary } = entryActions(item);
  if (!primary || !opensReviewSheet(item, primary)) return null;
  const href = primary.href ?? "";
  const query = href.indexOf("?");
  const linked = query >= 0 ? reviewFromUrl(href.slice(query).split("#")[0] ?? "") : null;
  return linked === null ? item.id : linked;
}

export function InboxReview({
  permissions,
  sheet,
}: {
  permissions: readonly string[];
  sheet: ReviewSheetState;
}) {
  const attention = useAttention(permissions);
  const item = sheet.id
    ? (attention.query.data?.items.find((entry) => entry.id === sheet.id) ?? null)
    : null;
  return <InboxReviewSheet id={sheet.id} item={item} onClose={sheet.close} />;
}

function InboxReviewSheet({
  id,
  item,
  onClose,
}: {
  id: string | null;
  item: AttentionItem | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const day = (value: string) => formatDate(locale, value);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  return (
    <RecordSheet
      open={Boolean(id)}
      onOpenChange={(open) => !open && onClose()}
      title={
        item
          ? item.subject?.kind === "workflow"
            ? attentionRow(item, t, day).reason
            : attentionRow(item, t, day).name
          : t("ibx.review.title")
      }
      subtitle={
        item?.subject?.kind === "workflow" && item.subject.name ? (
          <a href={absolute(workflowHref(item.subject.id))} data-testid="attention-review-workflow">
            {item.subject.name}
          </a>
        ) : undefined
      }
      action={
        <span
          ref={setActionsSlot}
          className="flex items-center gap-2 empty:hidden"
          data-testid="attention-review-actions"
        />
      }
      titleTestId="attention-review-title"
      testId="attention-review"
      closeTestId="attention-review-close"
    >
      {item && item.subject?.kind !== "workflow" ? (
        <SummaryLine text={attentionRow(item, t, day).reason} testId="attention-review-reason" />
      ) : null}
      {item ? <ReviewDetail item={item} /> : null}
      {id ? (
        <ReviewBody key={id} id={id} item={item} onClose={onClose} actionsSlot={actionsSlot} />
      ) : null}
    </RecordSheet>
  );
}

const REVIEW_STACK = "flex flex-col gap-4";

function ReviewBody({
  id,
  item,
  onClose,
  actionsSlot,
}: {
  id: string;
  item: AttentionItem | null;
  onClose: () => void;
  actionsSlot: HTMLElement | null;
}) {
  const { t } = useI18n();
  const session = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const review = useReviewDecisions(reviewTarget(id), session.permissions);
  const [busyId, setBusyId] = useState<string | null>(null);
  const canDecidePatches = session.permissions.includes("workflow:write");
  const canDecideSkills =
    session.permissions.includes("skill:write") && session.permissions.includes("skill:activate");
  const { decisions, held, heldHooks } = review;
  const closed = useRef(false);
  const closeOnce = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    onClose();
  }, [onClose]);
  const openCount = decisions.length + held.length + heldHooks.length;
  const loaded = review.access === "readable" && !review.isPending && !review.failed;
  const listed = item !== null;
  const seen = useRef<{ open: number | null; listed: boolean }>({ open: null, listed: false });
  useEffect(() => {
    const before = seen.current;
    seen.current = { open: loaded ? openCount : before.open, listed: before.listed || listed };
    if (
      reviewSettles({
        openBefore: before.open,
        openNow: loaded ? openCount : 0,
        listedBefore: before.listed,
        listedNow: listed,
      }) &&
      (loaded || !listed)
    )
      closeOnce();
  }, [loaded, openCount, listed, closeOnce]);

  const refresh = () => {
    for (const queryKey of [["decisions"], ["attention"], ["patch-candidate"]])
      void queryClient.invalidateQueries({ queryKey });
  };
  const decide = useMutation({
    mutationFn: async (input: {
      item: DecisionItem;
      approve: boolean;
      reason: string;
      reviewDigest?: string;
      acceptedOperations?: number[];
    }) => {
      if (input.item.kind === "patch") {
        if (!input.approve) return rejectPatchCandidate(input.item.id, input.reason);
        return input.acceptedOperations
          ? approveAcceptedOperations(
              input.item.id,
              input.reviewDigest ?? "",
              input.acceptedOperations,
            )
          : approvePatchCandidate(input.item.id, input.reviewDigest ?? "");
      }
      return input.approve
        ? approveSkillCandidate(input.item.id, input.item.reviewDigest ?? "")
        : rejectSkillCandidate(input.item.id, input.reason);
    },
    onMutate: (input) => {
      setBusyId(input.item.id);
      const remaining = decisions.filter((entry) => entry.id !== input.item.id).length;
      const settles = remaining === 0 && held.length === 0 && heldHooks.length === 0;
      if (settles && item) hideAttentionEntry(item);
      return { settles };
    },
    onSuccess: (_result, input, context) => {
      if (context?.settles) closeOnce();
      toast.success(t(input.approve ? "decisions.approved" : "decisions.rejected"), {
        description: (
          <a
            href={absolute(
              auditHref({
                resourceType: input.item.kind === "patch" ? "patch_candidate" : "skill_candidate",
                resourceId: input.item.id,
              }),
            )}
            className="underline underline-offset-2"
            data-testid="attention-decided-audit"
          >
            {t("ibx.review.audit")}
          </a>
        ),
      });
      refresh();
    },
    onError: (error) => {
      restoreAttentionEntry(id);
      reportFailure(t(decisionFailureKey(error)), error);
      refresh();
    },
    onSettled: () => setBusyId(null),
  });

  const { primary } = item ? entryActions(item) : { primary: null as AttentionAction | null };
  const forward = (access: ReviewAccess) => {
    const action = reviewForward(primary, access);
    return item && action?.href ? (
      <ActionButton
        onClick={() => void navigate(routerTarget(action.href ?? ""))}
        testId="attention-review-action"
      >
        {t(actionLabelKey(action, item))}
      </ActionButton>
    ) : null;
  };

  if (review.access !== "readable")
    return (
      <div className="flex flex-col items-start gap-3" data-testid="attention-review-body">
        <DataState
          state="empty"
          line={t(
            review.access === "not_permitted"
              ? "ibx.review.notPermitted"
              : "ibx.review.nothingToReview",
          )}
          testId={
            review.access === "not_permitted"
              ? "attention-review-not-permitted"
              : "attention-review-nothing"
          }
          action={forward(review.access)}
        />
      </div>
    );
  if (review.isPending && !review.failed)
    return (
      <div
        role="status"
        aria-busy="true"
        className={REVIEW_STACK}
        data-testid="attention-review-loading"
      >
        <span className="sr-only">{t("platform.inProgress")}</span>
        <DecisionCardSkeleton />
        <DecisionCardSkeleton />
      </div>
    );
  if (review.failed)
    return (
      <DataState
        state="error"
        line={t("overview.loadFailed")}
        onRetry={() => review.refetch()}
        testId="attention-review-error"
      />
    );

  return (
    <div className={REVIEW_STACK} data-testid="attention-review-body" data-sk-slot="queue">
      {held.map((schedule) => (
        <ScheduleReviewCard key={schedule.id} schedule={schedule} />
      ))}
      {heldHooks.map((hook) => (
        <InboundHookReviewCard key={hook.inbound_hook_id} hook={hook} />
      ))}
      {decisions.map((entry, index) => (
        <DecisionCard
          key={entry.id}
          item={entry}
          index={index}
          testIdPrefix="review-decision"
          names={review.names}
          canReadRuns={review.canReadRuns}
          priority={item?.class === "decide" ? "normal" : "urgent"}
          busy={busyId === entry.id}
          canDecide={entry.kind === "patch" ? canDecidePatches : canDecideSkills}
          onApprove={(target, reviewDigest, acceptedOperations) =>
            decide.mutate({
              item: target,
              approve: true,
              reason: "",
              reviewDigest,
              ...(acceptedOperations ? { acceptedOperations } : {}),
            })
          }
          onReject={(target, reason) => decide.mutate({ item: target, approve: false, reason })}
          permissions={session.permissions}
          onDecided={() => {
            for (const queryKey of [["decisions"], ["attention"], ["skill-candidates"]])
              void queryClient.invalidateQueries({ queryKey });
          }}
          actionsSlot={openCount === 1 && decisions.length === 1 ? actionsSlot : null}
        />
      ))}
      {openCount === 0 ? (
        <DataState
          state="empty"
          line={t("ibx.review.nothingOpen")}
          testId="attention-review-empty"
          action={forward(review.access)}
        />
      ) : null}
    </div>
  );
}
