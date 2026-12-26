import type { CollectionConfig } from "@ui/lib/collection";
import type { EntityKind } from "@ui/lib/flow-vocabulary";
import type { CollectionEntry } from "@ui/organisms/collection";
import type { IntakeClip } from "@/api/intake";
import {
  type AttentionItem,
  actionLabelKey,
  attentionRow,
  attentionSentence,
  attentionTarget,
  entryActions,
  isOneTimeOffer,
  type SnoozedAttentionItem,
  sentenceText,
} from "@/features/overview";
import type { Translate, TranslationKey } from "@/lib/i18n";

export const INBOX_KINDS = [
  "approval",
  "question",
  "error",
  "support",
  "result",
  "collected",
] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

export const INBOX_KIND_ICON = {
  approval: "approval",
  question: "question",
  error: "error",
  support: "helpdesk",
  result: "result",
  collected: "collected",
} as const satisfies Record<InboxKind, EntityKind>;

export const INBOX_KIND_KEYS = {
  approval: "ibx.kind.approval",
  question: "ibx.kind.question",
  error: "ibx.kind.error",
  support: "ibx.kind.support",
  result: "ibx.kind.result",
  collected: "ibx.kind.collected",
} as const satisfies Record<InboxKind, TranslationKey>;

export const INBOX_DAYS = ["today", "yesterday", "week", "older"] as const;
export type InboxDay = (typeof INBOX_DAYS)[number];

export const INBOX_DAY_KEYS = {
  today: "ibx.day.today",
  yesterday: "ibx.day.yesterday",
  week: "ibx.day.week",
  older: "ibx.day.older",
} as const satisfies Record<InboxDay, TranslationKey>;

export const SUPPORT_CATEGORY = "support";

export type InboxSource =
  | { type: "attention"; item: AttentionItem }
  | { type: "snoozed"; item: SnoozedAttentionItem }
  | { type: "clips"; clips: readonly IntakeClip[] };

export interface InboxItem {
  id: string;
  kind: InboxKind;
  title: string;
  detail?: string | undefined;
  status?: CollectionEntry["status"];
  at: string;
  action: { label: string; href: string } | null;
  source: InboxSource;
}

export function answerConversation(
  item: Pick<AttentionItem, "kind" | "reason" | "actions">,
): string | null {
  if (item.reason !== "awaiting_answer" || item.kind !== "task") return null;
  const href = item.actions.find((action) => action.primary)?.href ?? "";
  return /\/chat\/([0-9a-f-]{36})(?=[?#]|$)/i.exec(href)?.[1] ?? null;
}

const FAILING_CLASSES: ReadonlySet<string> = new Set(["failing", "stopped"]);

export function attentionKind(item: Pick<AttentionItem, "class" | "reason">): InboxKind {
  if (item.reason === "task_result_ready") return "result";
  if (item.reason === "awaiting_answer" || item.reason === "input_required") return "question";
  if (FAILING_CLASSES.has(item.class)) return "error";
  return "approval";
}

export function attentionInboxItem(
  item: AttentionItem,
  t: Translate,
  now: number,
  day: (value: string) => string = (value) => value.slice(0, 10),
): InboxItem {
  const primary = entryActions(item).primary;
  const retirement = item.kind === "connector" && item.reason === "needs_update";
  const dated = item.deadline !== null && Number.isFinite(Date.parse(item.deadline));
  const sentence =
    retirement &&
    (item.class !== "failing" || (dated && Date.parse(item.deadline as string) <= now))
      ? dated
        ? t(item.class === "failing" ? "ibx.retirement.past" : "ibx.retirement.soon", {
            date: day(item.deadline as string),
          })
        : t("ibx.retirement.undated")
      : sentenceText(attentionSentence(item, t, now));
  const subject = item.subject && "name" in item.subject ? item.subject.name : null;
  return {
    id: `attention:${item.id}`,
    kind: attentionKind(item),
    title: subject ?? sentence,
    detail: subject
      ? item.reason === "knowledge_review_due"
        ? t("overview.short.knowledge_review_due")
        : sentence
      : undefined,
    ...(retirement
      ? {
          status: {
            label: t(attentionRow(item, t).badge.label),
            tone: item.class === "failing" ? ("danger" as const) : ("warning" as const),
          },
        }
      : {}),
    at: item.since ?? new Date(now).toISOString(),
    action: primary
      ? { label: t(actionLabelKey(primary, item)), href: attentionTarget(primary, item) }
      : null,
    source: { type: "attention", item },
  };
}

export function snoozedInboxItem(
  item: SnoozedAttentionItem,
  t: Translate,
  now: number,
  dateTime: (value: string) => string,
): InboxItem {
  return {
    ...attentionInboxItem(item, t, now),
    id: `snoozed:${item.attention_key}`,
    status: undefined,
    detail: item.dismissed
      ? t("ibx.untilChanged")
      : t("overview.snoozed.until", { date: dateTime(item.snoozed_until) }),
    action: null,
    source: { type: "snoozed", item },
  };
}

export function canShowTomorrow(item: Pick<InboxItem, "source">): boolean {
  return item.source.type === "attention" && !isOneTimeOffer(item.source.item);
}

export function clipSource(clip: Pick<IntakeClip, "original_snapshot">): string | null {
  const snapshot = clip.original_snapshot;
  const url = "source_url" in snapshot ? snapshot.source_url : null;
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function latest(clips: readonly Pick<IntakeClip, "created_at">[]): string {
  return (
    clips
      .map((clip) => clip.created_at)
      .sort()
      .at(-1) ?? ""
  );
}

export function clipInboxItems(
  clips: readonly IntakeClip[],
  input: {
    t: Translate;
    href: (ids: readonly string[]) => string;
    entryHref: (id: string) => string;
  },
): InboxItem[] {
  const { t } = input;
  const open = clips.filter((clip) => clip.state === "collected" || clip.state === "reviewing");
  const support = open.filter((clip) => clip.category === SUPPORT_CATEGORY);
  const collected = open.filter((clip) => clip.category !== SUPPORT_CATEGORY);
  const bundles = new Map<string, IntakeClip[]>();
  const single: IntakeClip[] = [];
  for (const clip of collected) {
    const source = clipSource(clip);
    if (source) bundles.set(source, [...(bundles.get(source) ?? []), clip]);
    else single.push(clip);
  }
  const supportItems = support.map(
    (clip): InboxItem => ({
      id: `clip:${clip.id}`,
      kind: "support",
      title: clip.title,
      at: clip.updated_at,
      action: { label: t("ibx.open"), href: input.entryHref(clip.id) },
      source: { type: "clips", clips: [clip] },
    }),
  );
  const bundleItems = [...bundles].map(([source, members]): InboxItem => {
    const first = members[0];
    if (members.length === 1 && first)
      return {
        id: `clip:${first.id}`,
        kind: "collected",
        title: first.title,
        at: first.created_at,
        action: { label: t("ibx.open"), href: input.entryHref(first.id) },
        source: { type: "clips", clips: members },
      };
    return {
      id: `clips:${source}`,
      kind: "collected",
      title: t("ibx.clips", { source, count: members.length }),
      at: latest(members),
      action: { label: t("ibx.together"), href: input.href(members.map((clip) => clip.id)) },
      source: { type: "clips", clips: members },
    };
  });
  const singleItems = single.map(
    (clip): InboxItem => ({
      id: `clip:${clip.id}`,
      kind: "collected",
      title: clip.title,
      at: clip.created_at,
      action: { label: t("ibx.open"), href: input.entryHref(clip.id) },
      source: { type: "clips", clips: [clip] },
    }),
  );
  return [...supportItems, ...bundleItems, ...singleItems];
}

export function inboxDay(at: string, now: Date): InboxDay {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const time = new Date(at).getTime();
  if (time >= start.getTime()) return "today";
  if (time >= start.getTime() - 86_400_000) return "yesterday";
  if (time >= start.getTime() - 6 * 86_400_000) return "week";
  return "older";
}

export function sortByUrgency(items: readonly InboxItem[]): InboxItem[] {
  return [...items].sort(
    (a, b) => INBOX_KINDS.indexOf(a.kind) - INBOX_KINDS.indexOf(b.kind) || b.at.localeCompare(a.at),
  );
}

export function inboxConfig(t: Translate, now: Date): CollectionConfig<InboxItem> {
  return {
    id: (item) => item.id,
    text: (item) =>
      [
        item.title,
        item.detail ?? "",
        ...(item.source.type === "clips" ? item.source.clips.map((clip) => clip.body) : []),
      ].join(" "),
    filters: [
      { id: "all", label: t("col.filter.all"), test: () => true, dot: "bg-foreground" },
      ...INBOX_KINDS.map((kind) => ({
        id: kind,
        label: t(INBOX_KIND_KEYS[kind]),
        test: (item: InboxItem) => item.kind === kind,
      })),
    ],
    groupings: [
      { id: "kind", label: t("col.group.kind"), key: (item) => t(INBOX_KIND_KEYS[item.kind]) },
      {
        id: "day",
        label: t("col.group.day"),
        key: (item) => t(INBOX_DAY_KEYS[inboxDay(item.at, now)]),
      },
      { id: "none", label: t("col.group.none"), key: null },
    ],
    order: [
      ...INBOX_KINDS.map((kind) => t(INBOX_KIND_KEYS[kind])),
      ...INBOX_DAYS.map((day) => t(INBOX_DAY_KEYS[day])),
    ],
    limit: 8,
    defaultView: "rows",
  };
}

export function tomorrowMorning(now: Date): string {
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  next.setHours(8, 0, 0, 0);
  return next.toISOString();
}

export function attentionKey(item: Pick<AttentionItem, "id" | "class" | "reason">): string {
  return `${item.id}|${item.class}|${item.reason}`;
}
