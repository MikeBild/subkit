import type { ConversationReference } from "@/api/client";

export interface QueuedTurn {
  message: string;
  references: ConversationReference[];
  trayIds: string[];
}

export type QueueAction =
  | { type: "queue"; turn: QueuedTurn }
  | { type: "remove" }
  | { type: "take" };

export function queueReducer(state: QueuedTurn | null, action: QueueAction): QueuedTurn | null {
  switch (action.type) {
    case "queue":
      if (!state) return action.turn;
      return {
        message: [state.message, action.turn.message].filter(Boolean).join("\n\n"),
        references: [...state.references, ...action.turn.references],
        trayIds: [...new Set([...state.trayIds, ...action.turn.trayIds])],
      };
    case "remove":
    case "take":
      return null;
  }
}

export function readyToSend(queued: QueuedTurn | null, busy: boolean): queued is QueuedTurn {
  return queued !== null && !busy;
}
