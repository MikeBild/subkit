import { type ChatTimeMark, chatTimeMarks } from "@ui/lib/chat-time";
import { bubbleSide } from "./bubble-model";

export interface TranscriptTimeItem {
  at: string | null | undefined;
  role: string;
  shown: boolean;
}

const NO_MARK: ChatTimeMark = { day: false, time: false };

export function transcriptTimeMarks(
  items: readonly TranscriptTimeItem[],
  timeZone: string,
): ChatTimeMark[] {
  const visible = items.flatMap((item, index) =>
    item.shown && item.at ? [{ index, at: item.at, side: bubbleSide(item.role) }] : [],
  );
  const marks = chatTimeMarks(visible, timeZone);
  const result = items.map(() => NO_MARK);
  visible.forEach((entry, position) => {
    result[entry.index] = marks[position] ?? NO_MARK;
  });
  return result;
}
