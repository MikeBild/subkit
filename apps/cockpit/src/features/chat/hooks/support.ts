import { useCallback, useSyncExternalStore } from "react";
import { captureSupportScreenshot, openFeedback, useSendSupportReport } from "@/features/feedback";
import {
  newSupportDraft,
  reduceSupport,
  type SupportDraft,
  type SupportEvent,
  type SupportFact,
  type SupportPrefill,
  supportMessage,
} from "../model/support";

export function createSupportStore(id: () => string = () => crypto.randomUUID()) {
  let state: SupportDraft | null = null;
  const listeners = new Set<() => void>();
  const set = (next: SupportDraft | null) => {
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    open(prefill: SupportPrefill = {}): void {
      if (state && (state.phase === "draft" || state.phase === "failed")) {
        set(
          prefill.problem && !state.problem.trim()
            ? reduceSupport(state, { type: "typed", problem: prefill.problem })
            : state,
        );
        return;
      }
      set(newSupportDraft(id(), prefill));
    },
    dispatch(event: SupportEvent): void {
      if (state) set(reduceSupport(state, event));
    },
    close(): void {
      set(null);
    },
  };
}

export type SupportStore = ReturnType<typeof createSupportStore>;

let shared: SupportStore | null = null;

export function supportStore(): SupportStore {
  shared ??= createSupportStore();
  return shared;
}

export function chatReachable(status: { status: string } | null, online: boolean): boolean {
  return online && status?.status !== "offline";
}

export function openSupport(prefill: SupportPrefill, reachable = true): void {
  if (!reachable) {
    openFeedback({ kind: "bug", ...(prefill.problem ? { text: prefill.problem } : {}) });
    return;
  }
  supportStore().open(prefill);
}

export function useSupportDraft(store: SupportStore = supportStore()): SupportDraft | null {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

export function useSendSupport(
  route: string,
  extra: readonly SupportFact[] = [],
  store: SupportStore = supportStore(),
) {
  const sendReport = useSendSupportReport(route);
  return useCallback(async () => {
    const draft = store.get();
    if (!draft) return;
    store.dispatch({ type: "send" });
    if (store.get()?.phase !== "sending") return;
    const screenshot = draft.screenshot ? await captureSupportScreenshot() : null;
    const outcome = await sendReport({
      requestId: draft.id,
      text: supportMessage({ ...draft, context: [...draft.context, ...extra] }),
      diagnostics: draft.diagnostics,
      screenshot,
    });
    switch (outcome.kind) {
      case "sent":
        store.dispatch({ type: "delivered" });
        return;
      case "queued":
        store.dispatch({ type: "queued" });
        return;
      case "failed":
        store.dispatch({ type: "failed" });
        return;
    }
  }, [sendReport, store, extra]);
}

export function openSupportForm(draft: SupportDraft | null): void {
  openFeedback({ kind: "bug", ...(draft ? { text: supportMessage(draft) } : {}) });
}
