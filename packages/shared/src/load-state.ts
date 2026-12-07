import { assertNever } from "./assert-never.ts";

export type LoadState<T, E = unknown> =
  | { readonly status: "idle" }
  | { readonly status: "loading"; readonly previous?: T }
  | { readonly status: "error"; readonly error: E; readonly previous?: T }
  | { readonly status: "success"; readonly data: T };

export type LoadStatus = LoadState<unknown>["status"];

export const LOAD_STATUSES = [
  "idle",
  "loading",
  "error",
  "success",
] as const satisfies readonly LoadStatus[];

export const idle = (): LoadState<never, never> => ({ status: "idle" });

export function loading<T>(previous?: T): LoadState<T, never> {
  return previous === undefined ? { status: "loading" } : { status: "loading", previous };
}

export function loadError<E, T = never>(error: E, previous?: T): LoadState<T, E> {
  return previous === undefined ? { status: "error", error } : { status: "error", error, previous };
}

export function loaded<T>(data: T): LoadState<T, never> {
  return { status: "success", data };
}

export function isSettled<T, E>(state: LoadState<T, E>): boolean {
  return state.status === "success" || state.status === "error";
}

export function dataOf<T, E>(state: LoadState<T, E>): T | undefined {
  switch (state.status) {
    case "idle":
      return undefined;
    case "loading":
    case "error":
      return state.previous;
    case "success":
      return state.data;
    default:
      return assertNever(state);
  }
}

export function mapLoadState<T, U, E>(
  state: LoadState<T, E>,
  map: (data: T) => U,
): LoadState<U, E> {
  switch (state.status) {
    case "idle":
      return state;
    case "loading":
      return loading(state.previous === undefined ? undefined : map(state.previous));
    case "error":
      return loadError(state.error, state.previous === undefined ? undefined : map(state.previous));
    case "success":
      return loaded(map(state.data));
    default:
      return assertNever(state);
  }
}

export function matchLoadState<T, E, R>(
  state: LoadState<T, E>,
  handlers: {
    idle: () => R;
    loading: (previous: T | undefined) => R;
    error: (error: E, previous: T | undefined) => R;
    success: (data: T) => R;
  },
): R {
  switch (state.status) {
    case "idle":
      return handlers.idle();
    case "loading":
      return handlers.loading(state.previous);
    case "error":
      return handlers.error(state.error, state.previous);
    case "success":
      return handlers.success(state.data);
    default:
      return assertNever(state);
  }
}
