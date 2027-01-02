import { formatBytes } from "@shared/file-kinds.ts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { IconTile } from "@ui/atoms/icon-tile";
import { Panel } from "@ui/atoms/pill";
import { FILE_ICON } from "@ui/lib/files";
import { DropdownMenuItem } from "@ui/molecules/dropdown-menu";
import { ConfirmDialog } from "@ui/organisms/confirm-dialog";
import { dialogFailure } from "@ui/organisms/dialog-frame";
import { MarkdownDocument } from "@ui/organisms/markdown-document";
import { Timeline } from "@ui/organisms/timeline";
import {
  Bot,
  CheckCircle2,
  ExternalLink,
  Globe,
  type LucideIcon,
  MessageSquare,
  Sparkles,
  StickyNote,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ApiError, getConversation } from "@/api/client";
import {
  confirmIntakeProposal,
  deleteDiscardedIntakeClip,
  getIntakeClip,
  getIntakeDefaultCategory,
  listIntakeCategories,
  rejectIntakeProposal,
  setIntakeClipState,
  updateIntakeClip,
} from "@/api/intake";
import { tenantContentHref } from "@/api/tenant-context";
import { useActorDirectory } from "@/app/actor-directory";
import { actorLabel } from "@/app/actor-directory-model";
import { chatNewHref, conversationHref, recordHref, routerTarget } from "@/app/links";
import { useSession } from "@/app/session";
import { useOptionalSession } from "@/app/session-context";
import { Button } from "@/components/cockpit/patterns/controls";
import { searchWithTab, tabFromSearch } from "@/components/cockpit/patterns/page-tabs";
import { CollapsibleSection } from "@/components/cockpit/patterns/section";
import {
  type EntryAttachment,
  entryStrip,
  entryView,
  isOpenEntry,
  type Origin,
} from "@/features/knowledge/model/knowledge";
import { humanizeCategory } from "@/features/workflows/model";
import { reportFailure } from "@/lib/action-failure";
import { useI18n } from "@/lib/i18n-context";
import { IntakeEditDialog } from "./intake-dialogs";
import { ProposalCard } from "./intake-proposal";
import {
  intakeConversationId,
  intakeEvents,
  intakeWriteFailureKey,
  publishedDate,
  sessionLabel,
  sessionPlace,
  sessionSnapshot,
} from "./model/intake-model";
import { KEYS, useProposals, useRefreshKnowledge } from "./queries";
import { ChatMenu, DetailShell, DetailShellSkeleton, Loaded, useRel } from "./shell";

export const ORIGIN_ICON: Record<Origin, LucideIcon> = {
  browser: Globe,
  assistant: Bot,
  note: StickyNote,
};
const ORIGIN_KEY = {
  browser: "kn.inbox.origin.browser",
  assistant: "kn.inbox.origin.assistant",
  note: "kn.inbox.origin.note",
} as const;
export function useIntakeCategories() {
  const enabled = useOptionalSession()?.permissions.includes("intake:read") ?? false;
  const categories = useQuery({
    queryKey: ["intake", "categories"],
    queryFn: () => listIntakeCategories(),
    enabled,
  });
  const fallback = useQuery({
    queryKey: ["intake", "default-category"],
    queryFn: () => getIntakeDefaultCategory(),
    enabled,
  });
  const values = [
    ...new Set([
      ...(fallback.data ? [fallback.data.category] : []),
      ...(categories.data?.categories.map((entry) => entry.category) ?? []),
    ]),
  ];
  return { values, fallback: fallback.data?.category };
}

export function InboxEntryPage({ id }: { id: string }) {
  const item = useQuery({ queryKey: KEYS.entry(id), queryFn: () => getIntakeClip(id) });
  const proposals = useProposals();
  return (
    <Loaded query={item} skeleton={<DetailShellSkeleton />}>
      {(clip) => <EntryDetail key={clip.id} clip={clip} proposals={proposals.data?.items ?? []} />}
    </Loaded>
  );
}

type Clip = Awaited<ReturnType<typeof getIntakeClip>>;
type Proposal = NonNullable<ReturnType<typeof useProposals>["data"]>["items"][number];

const TABS = ["content", "review", "history"] as const;
const EVENT_KEY = {
  collected: "kn.inbox.event.collected",
  proposed: "kn.inbox.event.proposed",
  changed: "kn.inbox.event.changed",
  confirmed: "kn.inbox.event.confirmed",
  rejected: "kn.inbox.event.rejected",
  discarded: "kn.inbox.event.discarded",
} as const;
const EVENT_TONE = {
  collected: "info",
  proposed: "info",
  changed: "warning",
  confirmed: "success",
  rejected: "neutral",
  discarded: "neutral",
} as const;

function EntryDetail({ clip, proposals }: { clip: Clip; proposals: Proposal[] }) {
  const { t, dateTime, locale } = useI18n();
  const navigate = useNavigate();
  const router = useRouter();
  const session = useSession();
  const client = useQueryClient();
  const refresh = useRefreshKnowledge();
  const rel = useRel();
  const directory = useActorDirectory(true);
  const cats = useIntakeCategories();
  const e = entryView(clip, proposals);
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const params = new URLSearchParams(search);
  const related = proposals.filter((p) => p.revision.items.some((x) => x.id === clip.id));
  const openProposals = related.filter((p) => p.status !== "confirmed" && p.status !== "rejected");
  const [firstTab] = useState(() =>
    e.status === "review" || openProposals.length ? "review" : "content",
  );
  const tab = tabFromSearch(search, "tab", TABS, firstTab);
  const setTab = (next: string) =>
    router.history.replace(
      `${window.location.pathname}${searchWithTab(window.location.search, "tab", next, firstTab)}${window.location.hash}`,
    );
  const focus = params.get("proposal");
  const I = ORIGIN_ICON[e.origin];
  const canWrite = session.permissions.includes("intake:write");
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const snapshot = sessionSnapshot(clip.original_snapshot);
  const conversationId = snapshot ? intakeConversationId(snapshot) : null;
  const conversation = useQuery({
    queryKey: ["conversation", conversationId],
    queryFn: () => getConversation(conversationId ?? ""),
    enabled: session.permissions.includes("conversation:read") && !!conversationId,
    retry: false,
  });
  const write = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: KEYS.entry(clip.id) });
      void refresh();
    },
    onError: (error) => reportFailure(t(intakeWriteFailureKey(error)), error),
  });
  const edit = useMutation({
    mutationFn: (input: Parameters<typeof updateIntakeClip>[1]) => updateIntakeClip(clip.id, input),
    onSuccess: () => {
      setEditing(false);
      void client.invalidateQueries({ queryKey: KEYS.entry(clip.id) });
      void refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteDiscardedIntakeClip(clip.id, clip.version),
    onSuccess: () => {
      toast.success(t("intake.deleteSuccess"));
      void refresh();
      void navigate({ to: "/intake" });
    },
    onError: (error) =>
      reportFailure(
        t(
          error instanceof ApiError && error.status === 409
            ? "intake.deleteConflict"
            : "common.actionFailed",
        ),
        error,
      ),
  });
  const setState = (state: "collected" | "discarded") =>
    write.mutate(() => setIntakeClipState(clip.id, { state, expected_version: clip.version }));
  const strip = entryStrip(e);
  const resultHref = e.result
    ? recordHref(e.result.kind === "skill" ? "skills" : "knowledge", e.result.id)
    : null;
  const stripText =
    strip.key === "accepted"
      ? t(
          e.result?.kind === "skill"
            ? "kn.inbox.strip.acceptedSkill"
            : "kn.inbox.strip.acceptedSource",
        )
      : strip.key === "rejected"
        ? t("kn.inbox.strip.rejected")
        : strip.key === "review"
          ? t("kn.inbox.strip.review")
          : t("kn.inbox.strip.collected", { when: rel(e.created) });
  const stripAction =
    strip.action === "openResult" && resultHref ? (
      <Button
        data-testid="kn-inbox-open-result"
        size="sm"
        variant="outline"
        onClick={() => void navigate({ to: resultHref })}
      >
        {t(e.result?.kind === "skill" ? "kn.inbox.openSkill" : "kn.inbox.openSource")}
      </Button>
    ) : clip.state === "discarded" && canWrite ? (
      <Button
        data-testid="kn-inbox-restore"
        size="sm"
        variant="outline"
        disabled={write.isPending}
        onClick={() => setState("collected")}
      >
        {t("intake.restore")}
      </Button>
    ) : strip.action === "review" ? (
      <Button
        data-testid="kn-inbox-strip-review"
        size="sm"
        variant="outline"
        onClick={() => setTab("review")}
      >
        {t("kn.tab.review")}
      </Button>
    ) : undefined;
  const references = [{ type: "intake_item" as const, id: clip.id }];
  const events = intakeEvents(clip, related);
  const collector = actorLabel(directory, clip.collected_by, t);
  const evidence = clip.evidence ?? [];
  const hiddenEvidence = (clip.evidence_total ?? 0) - evidence.length;
  const published = publishedDate(clip.original_snapshot.published_at, dateTime);
  const author = clip.original_snapshot.source_author;
  const review = openProposals.length ? (
    <div className="flex flex-col gap-4">
      {openProposals.map((proposal) => (
        <ProposalCard
          key={proposal.id}
          proposal={proposal}
          permissions={session.permissions}
          focused={proposal.id === focus}
          onConfirm={() =>
            write.mutate(() =>
              confirmIntakeProposal(proposal.id, {
                expected_revision: proposal.revision.revision,
                digest: proposal.revision.digest,
              }),
            )
          }
          onReject={() =>
            write.mutate(() =>
              rejectIntakeProposal(proposal.id, { expected_revision: proposal.revision.revision }),
            )
          }
        />
      ))}
    </div>
  ) : (
    <Panel>
      <p className="text-sm text-muted-foreground">{t("kn.inbox.noSuggestion")}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {session.permissions.includes("conversation:write") && (
          <ChatMenuButton
            label={t("kn.inbox.reviewInChat")}
            prompt={`${t("kn.inbox.prompt.review")}: ${e.title}`}
            references={references}
          />
        )}
        {canWrite && isOpenEntry(e) && (
          <Button
            data-testid="kn-inbox-discard"
            variant="ghost"
            disabled={write.isPending}
            onClick={() => setState("discarded")}
          >
            <XCircle className="size-4" aria-hidden />
            {t("kn.inbox.reject")}
          </Button>
        )}
      </div>
    </Panel>
  );

  return (
    <>
      <DetailShell
        back={t("kn.inbox.title")}
        onBack={() => void navigate({ to: "/intake" })}
        icon={<IconTile icon={I} size="lg" />}
        title={e.title}
        sub={[t(ORIGIN_KEY[e.origin]), e.from, collector].filter(Boolean).join(" · ")}
        strip={{
          tone: strip.tone,
          text: stripText,
          ...(stripAction ? { action: stripAction } : {}),
        }}
        tab={tab}
        onTab={setTab}
        menu={
          <ChatMenu
            label={t("kn.detailMenu")}
            references={references}
            prompts={[t("kn.inbox.prompt.review"), t("kn.inbox.prompt.summarize")]}
            items={
              canWrite
                ? [
                    {
                      label: t("intake.editItem"),
                      onSelect: () => setEditing(true),
                      testId: "kn-inbox-edit",
                    },
                    ...(clip.state !== "discarded" && clip.state !== "admitted"
                      ? [
                          {
                            label: t("intake.discard"),
                            onSelect: () => setState("discarded"),
                            disabled: write.isPending,
                            testId: "kn-inbox-menu-discard",
                          },
                        ]
                      : []),
                    ...(clip.state === "discarded"
                      ? [
                          {
                            label: t("intake.delete"),
                            onSelect: () => setDeleting(true),
                            destructive: true,
                            testId: "kn-inbox-delete",
                          },
                        ]
                      : []),
                  ]
                : []
            }
            extra={
              <>
                {e.url ? (
                  <DropdownMenuItem asChild>
                    <a
                      data-testid="kn-inbox-openOriginal"
                      href={e.url}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      <ExternalLink className="size-4" aria-hidden />
                      {t("kn.inbox.openOriginal")}
                    </a>
                  </DropdownMenuItem>
                ) : null}
                {conversation.data ? (
                  <DropdownMenuItem
                    data-testid="kn-inbox-open-conversation"
                    onSelect={() =>
                      void navigate({ to: conversationHref(conversation.data.conversation.id) })
                    }
                  >
                    <MessageSquare className="size-4" aria-hidden />
                    {t("intake.openConversation")}
                  </DropdownMenuItem>
                ) : null}
              </>
            }
          />
        }
        tabs={[
          {
            id: "content",
            label: t("kn.tab.content"),
            content: (
              <div className="flex flex-col gap-4">
                {e.attachment && <AttachmentCard attachment={e.attachment} />}
                <MarkdownDocument text={e.body} underTitle={e.title} />
                {(evidence.length > 0 || snapshot?.evidence_excerpt.trim()) && (
                  <CollapsibleSection
                    label={t("intake.session.evidence")}
                    count={evidence.length || undefined}
                    testId="kn-inbox-evidence"
                  >
                    <div className="flex flex-col gap-3">
                      {evidence.length ? (
                        evidence.map((row) => (
                          <div key={row.id} className="rounded-lg border p-3">
                            <p className="mb-1 text-xs text-muted-foreground">
                              {[row.repo, dateTime(row.captured_at)].filter(Boolean).join(" · ")}
                            </p>
                            <MarkdownDocument text={row.excerpt} toolbar={false} toc={false} />
                          </div>
                        ))
                      ) : (
                        <MarkdownDocument
                          text={snapshot?.evidence_excerpt ?? ""}
                          toolbar={false}
                          toc={false}
                        />
                      )}
                      {hiddenEvidence > 0 && (
                        <p className="text-sm text-muted-foreground">
                          {t("intake.session.evidenceMore", { count: hiddenEvidence })}
                        </p>
                      )}
                    </div>
                  </CollapsibleSection>
                )}
                {clip.body !== clip.original_snapshot.body && (
                  <CollapsibleSection label={t("intake.originalSource")} testId="kn-inbox-original">
                    <MarkdownDocument
                      text={clip.original_snapshot.body}
                      toolbar={false}
                      toc={false}
                    />
                  </CollapsibleSection>
                )}
              </div>
            ),
          },
          {
            id: "review",
            label: openProposals.length
              ? `${t("kn.tab.review")} · ${openProposals.length}`
              : t("kn.tab.review"),
            content: review,
          },
          {
            id: "history",
            label: t("kn.tab.history"),
            content: (
              <Timeline
                lang={locale}
                time={(iso) => dateTime(iso)}
                items={events.map((ev) => ({
                  id: ev.id,
                  at: ev.at,
                  tone: EVENT_TONE[ev.kind],
                  icon:
                    ev.kind === "confirmed"
                      ? CheckCircle2
                      : ev.kind === "rejected" || ev.kind === "discarded"
                        ? XCircle
                        : I,
                  content: (
                    <p className="text-sm">
                      {t(EVENT_KEY[ev.kind])}
                      {ev.title ? ` · ${ev.title}` : ""}
                    </p>
                  ),
                }))}
              />
            ),
          },
        ]}
        facts={[
          { label: t("kn.fact.ref"), value: `@intake:${clip.id.slice(0, 8)}`, mono: true },
          {
            label: t("kn.col.category"),
            value: humanizeCategory(clip.category, t("catalog.categoryOther")),
          },
          ...(author ? [{ label: t("kn.inbox.author"), value: author }] : []),
          ...(published ? [{ label: t("kn.inbox.published"), value: published }] : []),
          ...(snapshot?.agent ? [{ label: t("intake.session.agent"), value: snapshot.agent }] : []),
          ...(snapshot?.session_id
            ? [
                {
                  label: t("intake.session.id"),
                  value: sessionLabel(snapshot.session_id, t),
                  mono: true,
                },
              ]
            : []),
          ...(snapshot && sessionPlace(snapshot)
            ? [{ label: t("intake.session.place"), value: sessionPlace(snapshot) ?? "" }]
            : []),
          { label: t("kn.fact.version"), value: String(clip.version) },
          { label: t("kn.fact.created"), value: dateTime(clip.created_at) },
          ...(e.url ? [{ label: t("kn.fact.address"), value: e.url, mono: true }] : []),
          { label: t("kn.fact.id"), value: clip.id, mono: true },
        ]}
      />
      {canWrite && (
        <IntakeEditDialog
          clip={editing ? clip : null}
          categories={cats.values}
          open={editing}
          pending={edit.isPending}
          error={
            edit.error instanceof ApiError && edit.error.status === 409
              ? t("intake.editConflict")
              : edit.isError
                ? dialogFailure(t("common.actionFailed"), edit.error)
                : null
          }
          conflict={edit.error instanceof ApiError && edit.error.status === 409}
          onReload={() => {
            edit.reset();
            void client.invalidateQueries({ queryKey: KEYS.entry(clip.id) });
          }}
          onOpenChange={(v) => {
            setEditing(v);
            if (!v) edit.reset();
          }}
          onSave={(_c, input) => edit.mutate(input)}
        />
      )}
      <ConfirmDialog
        destructive
        testId="kn-inbox-delete-confirm"
        open={deleting}
        onOpenChange={setDeleting}
        title={t("kn.deleteTitle", { name: clip.title })}
        consequence={t("intake.deleteConsequence")}
        confirmLabel={t("intake.delete")}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}

function ChatMenuButton({
  label,
  prompt,
  references,
}: {
  label: string;
  prompt: string;
  references: { type: "intake_item"; id: string }[];
}) {
  const navigate = useNavigate();
  return (
    <Button
      data-testid="kn-inbox-review-in-chat"
      variant="outline"
      onClick={() => void navigate(routerTarget(chatNewHref({ prompt, references })))}
    >
      <Sparkles className="size-4" aria-hidden />
      {label}
    </Button>
  );
}

function AttachmentCard({ attachment: a }: { attachment: EntryAttachment }) {
  const { t, locale } = useI18n();
  const href = tenantContentHref(`/v1/files/${encodeURIComponent(a.fileId)}/content`);
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex items-center gap-3">
        <IconTile icon={FILE_ICON[a.kind]} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{a.name}</p>
          <p className="text-xs text-muted-foreground">
            {t("kn.inbox.attachment")} · {formatBytes(a.size, locale)}
          </p>
        </div>
        {a.ready && (
          <Button asChild size="sm" variant="outline">
            <a
              data-testid="kn-inbox-open-file"
              href={href}
              target="_blank"
              rel="noreferrer noopener"
            >
              <ExternalLink className="size-4" aria-hidden />
              {t("kn.inbox.openFile")}
            </a>
          </Button>
        )}
      </div>
      {a.ready && a.kind === "image" && (
        <img src={href} alt={a.name} className="w-full rounded-lg border bg-background" />
      )}
    </div>
  );
}
