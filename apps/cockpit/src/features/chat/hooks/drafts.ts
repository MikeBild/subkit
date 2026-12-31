import { useMemo, useSyncExternalStore } from "react";
import type { ConversationReference } from "@/api/client";
import { useDirtyGuard } from "@/lib/use-dirty-guard";
import { addAttachments, type PendingAttachment } from "../api/attachments";
import { dedupeReferences } from "../model/mentions";
import type { ConversationSelection } from "../model/selection";

export interface QueuedTurn {
  message: string;
  references: ConversationReference[];
  trayIds: string[];
}

export interface ChatDraft {
  text: string;
  references: ConversationReference[];
  attachments: PendingAttachment[];
  trayIds: string[];
  queued: QueuedTurn | null;
  seeded: boolean;
}

export interface ChatDrafts {
  view: string;
  unsaved: readonly string[];
  opened: number;
  keys: Readonly<Record<string, string>>;
  drafts: Readonly<Record<string, ChatDraft>>;
}

const EMPTY: ChatDraft = {
  text: "",
  references: [],
  attachments: [],
  trayIds: [],
  queued: null,
  seeded: false,
};

const joined = (...texts: string[]) => texts.filter((text) => text.trim()).join("\n\n");
const union = (...ids: (readonly string[])[]) => [...new Set(ids.flat())];

function addTurn(first: QueuedTurn | null, second: QueuedTurn | null): QueuedTurn | null {
  if (!first || !second) return first ?? second;
  return {
    message: joined(first.message, second.message),
    references: dedupeReferences([...first.references, ...second.references]),
    trayIds: union(first.trayIds, second.trayIds),
  };
}

function mergeDrafts(first: ChatDraft, second: ChatDraft): ChatDraft {
  return {
    text: joined(first.text, second.text),
    references: dedupeReferences([...first.references, ...second.references]),
    attachments: addAttachments(first.attachments, second.attachments),
    trayIds: union(first.trayIds, second.trayIds),
    queued: addTurn(first.queued, second.queued),
    seeded: first.seeded || second.seeded,
  };
}

function unqueued(draft: ChatDraft): ChatDraft {
  if (!draft.queued) return draft;
  const { message, references, trayIds } = draft.queued;
  return mergeDrafts({ ...EMPTY, text: message, references, trayIds }, { ...draft, queued: null });
}

export function draftOf(state: ChatDrafts, key: string): ChatDraft {
  return state.drafts[key] ?? EMPTY;
}

const keyOf = (state: ChatDrafts, id: string) => state.keys[id] ?? id;

export function editDraft(
  state: ChatDrafts,
  key: string,
  change: (draft: ChatDraft) => Partial<ChatDraft>,
): ChatDrafts {
  const draft = draftOf(state, key);
  return { ...state, drafts: { ...state.drafts, [key]: { ...draft, ...change(draft) } } };
}

export function openDraft(
  state: ChatDrafts,
  selection: ConversationSelection,
  text = "",
): ChatDrafts {
  const folded = {
    ...state,
    drafts: Object.fromEntries(
      Object.entries(state.drafts).map(([key, draft]) => [key, unqueued(draft)]),
    ),
  };
  const waiting = state.unsaved.find((key) => key !== state.view) ?? state.unsaved[0];
  if (selection.kind === "existing") return { ...folded, view: keyOf(state, selection.id) };
  if (selection.kind === "new" && waiting) return { ...folded, view: waiting };
  const view = `new:${state.opened}`;
  const opened = {
    ...folded,
    view,
    unsaved: waiting ? state.unsaved : [view],
    opened: state.opened + 1,
  };
  return editDraft(opened, view, () => ({ text }));
}

export function startDrafts(selection: ConversationSelection, text: string): ChatDrafts {
  const state = openDraft({ view: "", unsaved: [], opened: 0, keys: {}, drafts: {} }, selection);
  return editDraft(state, state.view, () => ({ text }));
}

const ownerOf = (state: ChatDrafts, key: string) =>
  Object.keys(state.keys).find((id) => state.keys[id] === key) ?? null;

const without = (keys: readonly string[], key: string) => keys.filter((entry) => entry !== key);

function moveDraft(state: ChatDrafts, from: string, to: string): ChatDrafts {
  if (from === to) return state;
  const { [from]: moved = EMPTY, ...drafts } = state.drafts;
  return {
    ...state,
    view: state.view === from ? to : state.view,
    drafts: { ...drafts, [to]: mergeDrafts(moved, draftOf(state, to)) },
  };
}

export function bindDraft(state: ChatDrafts, id: string, key: string): ChatDrafts {
  const unsaved = without(state.unsaved, key);
  const known = keyOf(state, id);
  const owner = ownerOf(state, key);
  if (owner && owner !== id)
    return { ...state, unsaved, view: state.view === key ? known : state.view };
  if (state.keys[id] || known in state.drafts || state.view === known)
    return moveDraft({ ...state, unsaved }, key, known);
  return { ...state, unsaved, keys: { ...state.keys, [id]: key } };
}

export function sendFromDraft(
  state: ChatDrafts,
  key: string,
  trayIds: readonly string[],
): ChatDrafts {
  return editDraft({ ...state, unsaved: without(state.unsaved, key) }, key, (draft) => ({
    attachments: [],
    trayIds: draft.trayIds.filter((id) => !trayIds.includes(id)),
  }));
}

export function restoreDraft(
  state: ChatDrafts,
  origin: { key: string; id: string | null },
  failed: Partial<ChatDraft>,
): ChatDrafts {
  const add = (next: ChatDrafts, key: string) =>
    editDraft(next, key, (draft) => mergeDrafts({ ...EMPTY, ...failed }, draft));
  if (origin.id) return add(state, keyOf(state, origin.id));
  const others = without(state.unsaved, origin.key);
  const blank = others.find((key) => isBlank(draftOf(state, key)));
  return blank && state.view !== origin.key
    ? add(moveDraft(state, origin.key, blank), blank)
    : add({ ...state, unsaved: [...others, origin.key] }, origin.key);
}

export function discardDraft(state: ChatDrafts, id: string): ChatDrafts {
  const { [keyOf(state, id)]: _discarded, ...drafts } = state.drafts;
  return { ...state, drafts };
}

export function trayIdsHeldBack(state: ChatDrafts): Set<string> {
  return new Set(
    Object.entries(state.drafts).flatMap(([key, draft]) => [
      ...(key === state.view ? [] : draft.trayIds),
      ...(draft.queued?.trayIds ?? []),
    ]),
  );
}

function isBlank(draft: ChatDraft): boolean {
  return !draft.text.trim() && draft.attachments.length === 0 && draft.queued === null;
}

export function hasDraft(state: ChatDrafts): boolean {
  return Object.values(state.drafts).some((draft) => !isBlank(draft));
}

export function createDraftStore(selection: ConversationSelection, text: string) {
  let state = startDrafts(selection, text);
  const listeners = new Set<() => void>();
  const apply = (next: ChatDrafts) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const edit = (key: string, change: (draft: ChatDraft) => Partial<ChatDraft>) =>
    apply(editDraft(state, key, change));
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    state: () => state,
    edit,
    open: (next: ConversationSelection, seed: string) => apply(openDraft(state, next, seed)),
    conversationOf: (key: string) => ownerOf(state, key),
    bind: (id: string, key: string) => apply(bindDraft(state, id, key)),
    queue: (key: string, turn: QueuedTurn) =>
      edit(key, (draft) => ({ queued: addTurn(draft.queued, turn), trayIds: [] })),
    takeQueued: (key: string): QueuedTurn | null => {
      const { queued } = draftOf(state, key);
      if (queued) edit(key, () => ({ queued: null }));
      return queued;
    },
    takeForSend: (key: string, trayIds: readonly string[]): PendingAttachment[] => {
      const { attachments } = draftOf(state, key);
      apply(sendFromDraft(state, key, trayIds));
      return attachments;
    },
    restore: (origin: { key: string; id: string | null }, failed: Partial<ChatDraft>) =>
      apply(restoreDraft(state, origin, failed)),
    discard: (id: string) => apply(discardDraft(state, id)),
  };
}

export type ChatDraftStore = ReturnType<typeof createDraftStore>;

export function useCurrentDraft(store: ChatDraftStore) {
  const state = useSyncExternalStore(store.subscribe, store.state);
  useDirtyGuard(hasDraft(state));
  return {
    view: state.view,
    draft: draftOf(state, state.view),
    trayHeldBack: useMemo(() => trayIdsHeldBack(state), [state]),
  };
}
