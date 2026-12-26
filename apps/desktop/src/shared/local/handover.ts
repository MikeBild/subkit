import type { DeviceResult } from "@shared/device/protocol.ts";

export interface HandoverWait<T> {
  readonly command_id: string;
  readonly waiter: T;
}

export interface HandoverState<T> {
  readonly waiting: readonly HandoverWait<T>[];
}

export type HandoverEvent<T> =
  | { readonly type: "begin"; readonly command_id: string; readonly waiter: T }
  | { readonly type: "hand_back"; readonly command_id: string }
  | { readonly type: "abort"; readonly command_id: string }
  | { readonly type: "unavailable"; readonly command_id: string }
  | { readonly type: "stop" };

export type HandoverOutcome = "handed_back" | "unavailable" | "stopped";

export interface HandoverSettled<T> {
  readonly waiter: T;
  readonly outcome: HandoverOutcome;
}

export interface HandoverStep<T> {
  readonly state: HandoverState<T>;
  readonly settled: readonly HandoverSettled<T>[];
}

function settle<T>(
  state: HandoverState<T>,
  command_id: string,
  outcome: HandoverOutcome,
): HandoverStep<T> {
  return {
    state: { waiting: state.waiting.filter((wait) => wait.command_id !== command_id) },
    settled: state.waiting
      .filter((wait) => wait.command_id === command_id)
      .map((wait) => ({ waiter: wait.waiter, outcome })),
  };
}

export function stepHandover<T>(state: HandoverState<T>, event: HandoverEvent<T>): HandoverStep<T> {
  switch (event.type) {
    case "begin":
      return state.waiting.some((wait) => wait.command_id === event.command_id)
        ? { state, settled: [] }
        : {
            state: {
              waiting: [...state.waiting, { command_id: event.command_id, waiter: event.waiter }],
            },
            settled: [],
          };
    case "hand_back":
      return settle(state, event.command_id, "handed_back");
    case "abort":
      return settle(state, event.command_id, "stopped");
    case "unavailable":
      return settle(state, event.command_id, "unavailable");
    case "stop":
      return {
        state: { waiting: [] },
        settled: state.waiting.map((wait) => ({
          waiter: wait.waiter,
          outcome: "stopped" as const,
        })),
      };
  }
}

export const HANDOVER_UNAVAILABLE = {
  status: "failed",
  code: "handover_unavailable",
  detail:
    "The person could not take over the browser, so nothing was done on the page and they did not sign in. Tell the person in plain words what they need to do, and hand the browser over again only when they ask for it.",
} as const satisfies DeviceResult;

export const HANDOVER_TIMED_OUT = {
  status: "failed",
  code: "handover_timed_out",
  detail:
    "The person did not hand the browser or app back in time. Nobody stopped the task. Finish what is possible without them and say what is still open.",
} as const satisfies DeviceResult;

export function handoverResult(outcome: HandoverOutcome): DeviceResult {
  switch (outcome) {
    case "stopped":
      return { status: "stopped" };
    case "unavailable":
      return HANDOVER_UNAVAILABLE;
    case "handed_back":
      return { status: "done", output: { handed_back: true }, evidence: {} };
  }
}
