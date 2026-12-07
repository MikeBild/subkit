import { type HistoryEntry, mergeHistory, parseHistory, pushHistory } from "@ui/lib/input-history";
import { useCallback, useMemo, useState } from "react";
import { useSession } from "@/app/session";
import { historyStorageKey } from "../model/composer-history";

function readStored(key: string): HistoryEntry[] {
  try {
    return parseHistory(window.localStorage.getItem(key));
  } catch {
    return [];
  }
}

export function useComposerHistory(sent: readonly HistoryEntry[]) {
  const session = useSession();
  const key = historyStorageKey(session.tenant.id, session.principal.id);
  const [stored, setStored] = useState(() => ({ key, entries: readStored(key) }));
  const local = useMemo(
    () => (stored.key === key ? stored.entries : readStored(key)),
    [stored, key],
  );
  const entries = useMemo(() => mergeHistory([sent, local]), [sent, local]);
  const remember = useCallback(
    (text: string) => {
      setStored((current) => ({
        key,
        entries: pushHistory(current.key === key ? current.entries : [], text, Date.now()),
      }));
    },
    [key],
  );
  const keep = useCallback(
    (text: string) => {
      try {
        const next = pushHistory(readStored(key), text, Date.now());
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        return;
      }
    },
    [key],
  );
  return { entries, remember, keep };
}
