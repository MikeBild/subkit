/**
 * One column, one indent, one rhythm for the chat transcript.
 *
 * Everything SubKit shows (answer text, step groups, cards, receipts, next step, status)
 * starts at the same left edge as the answer bubble: the avatar (w-7) plus its gap (gap-3).
 */
export const CHAT_INDENT = "ps-10";

/** Gap between transcript items (turns and the elements between them). */
export const CHAT_TURN_GAP = "gap-4";

/** Gap between elements inside one message. */
export const CHAT_INNER_GAP = "mt-2";

/** Shared look of quiet one-line rows: step groups, receipts, live status, playbook line. */
export const CHAT_QUIET_ROW =
  "flex min-h-8 min-w-0 items-center gap-2 text-sm text-muted-foreground";
