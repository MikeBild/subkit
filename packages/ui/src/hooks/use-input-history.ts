import { HISTORY_IDLE, type HistoryCursor, historyKey } from "@ui/lib/input-history";
import { type KeyboardEvent, useCallback, useRef } from "react";

type TextField = HTMLTextAreaElement | HTMLInputElement;

export interface InputHistoryOptions {
  entries: readonly string[];
  setValue: (value: string) => void;
  blocked?: boolean;
}

export function useInputHistory({ entries, setValue, blocked = false }: InputHistoryOptions) {
  const cursor = useRef<HistoryCursor>(HISTORY_IDLE);
  const onKeyDown = useCallback(
    (event: KeyboardEvent<TextField>): boolean => {
      const field = event.currentTarget;
      const value = field.value;
      const move = historyKey(cursor.current, entries, {
        key: event.key,
        value,
        selectionStart: field.selectionStart ?? value.length,
        selectionEnd: field.selectionEnd ?? value.length,
        modified: event.shiftKey || event.altKey || event.ctrlKey || event.metaKey,
        composing: event.nativeEvent.isComposing || event.keyCode === 229,
        blocked,
      });
      if (!move) return false;
      event.preventDefault();
      if (event.key === "Escape") event.stopPropagation();
      cursor.current = move.cursor;
      if (move.value !== value) setValue(move.value);
      const end = move.value.length;
      field.setSelectionRange(end, end);
      field.ownerDocument.defaultView?.requestAnimationFrame(() => {
        if (field.value === move.value) field.setSelectionRange(end, end);
      });
      return true;
    },
    [entries, setValue, blocked],
  );
  return { onKeyDown };
}
