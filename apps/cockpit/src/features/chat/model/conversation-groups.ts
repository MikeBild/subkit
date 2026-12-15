export type ConversationGroupId = "pinned" | "waiting" | "today" | "yesterday" | "week" | "older";

export const CONVERSATION_GROUPS = [
  "pinned",
  "waiting",
  "today",
  "yesterday",
  "week",
  "older",
] as const satisfies readonly ConversationGroupId[];

export interface GroupableConversation {
  id: string;
  updated_at: string;
  last_activity_at?: string | null | undefined;
  outcome?: string | null | undefined;
  target_workflow_id?: string | null | undefined;
  task_id?: string | null | undefined;
}

export interface ConversationGroup<T> {
  id: ConversationGroupId;
  items: T[];
}

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

export function activityAt(conversation: GroupableConversation): string {
  return conversation.last_activity_at ?? conversation.updated_at;
}

export function conversationGroupOf(
  conversation: GroupableConversation,
  pinned: ReadonlySet<string>,
  now: Date,
): ConversationGroupId {
  if (pinned.has(conversation.id)) return "pinned";
  if (conversation.outcome === "awaiting_you") return "waiting";
  const at = Date.parse(activityAt(conversation));
  const today = startOfDay(now);
  if (Number.isNaN(at) || at >= today) return "today";
  if (at >= today - DAY) return "yesterday";
  if (at >= today - 6 * DAY) return "week";
  return "older";
}

export function subjectOf(conversation: GroupableConversation): string | null {
  if (conversation.task_id) return `task:${conversation.task_id}`;
  if (conversation.target_workflow_id) return `workflow:${conversation.target_workflow_id}`;
  return null;
}

export function clusterBySubject<T extends GroupableConversation>(ordered: readonly T[]): T[] {
  const clusters = new Map<string, T[]>();
  const slots: (T | T[])[] = [];
  for (const conversation of ordered) {
    const subject = subjectOf(conversation);
    if (!subject) {
      slots.push(conversation);
      continue;
    }
    const cluster = clusters.get(subject);
    if (cluster) cluster.push(conversation);
    else {
      const fresh = [conversation];
      clusters.set(subject, fresh);
      slots.push(fresh);
    }
  }
  return slots.flat() as T[];
}

export function groupConversations<T extends GroupableConversation>(
  conversations: readonly T[],
  pinned: ReadonlySet<string>,
  now: Date,
): ConversationGroup<T>[] {
  const ordered = [...conversations].sort((a, b) => activityAt(b).localeCompare(activityAt(a)));
  return CONVERSATION_GROUPS.map((id) => ({
    id,
    items: clusterBySubject(
      ordered.filter((conversation) => conversationGroupOf(conversation, pinned, now) === id),
    ),
  })).filter((group) => group.items.length > 0);
}

export function togglePinned(pinned: readonly string[], id: string): string[] {
  return pinned.includes(id) ? pinned.filter((entry) => entry !== id) : [id, ...pinned];
}

export function parsePinned(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
  } catch {
    return [];
  }
}
