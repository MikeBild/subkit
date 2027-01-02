import type { EventEmitter } from "node:events";

export interface LoggedRequest {
  at: string;
  surface: string;
  method: string;
  path: string;
  status: number;
}

export interface NetworkRow {
  method: string;
  origin: string;
  path: string;
  status: number | null;
  outcome: string;
}

export function recordCockpitNetwork(
  context: EventEmitter,
  base: string,
  http: LoggedRequest[],
  cdp?: (EventEmitter & { send: (...args: unknown[]) => Promise<unknown> }) | null,
): () => Promise<NetworkRow[]>;
