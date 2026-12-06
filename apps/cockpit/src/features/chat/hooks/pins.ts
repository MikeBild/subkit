import { useCallback, useMemo, useState } from "react";
import { parsePinned, togglePinned } from "../model/conversation-groups";

const PINNED_KEY = "sk-chat-pinned";

function readPinned(): string[] {
  try {
    return parsePinned(window.localStorage.getItem(PINNED_KEY));
  } catch {
    return [];
  }
}

export function usePinnedConversations() {
  const [pinned, setPinned] = useState<string[]>(readPinned);
  const toggle = useCallback((id: string) => {
    setPinned((current) => {
      const next = togglePinned(current, id);
      try {
        window.localStorage.setItem(PINNED_KEY, JSON.stringify(next));
      } catch {
        return next;
      }
      return next;
    });
  }, []);
  const set = useMemo(() => new Set(pinned), [pinned]);
  return { pinned: set, toggle };
}
