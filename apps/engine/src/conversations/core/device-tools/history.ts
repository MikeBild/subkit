import { type DeviceToolSpec, hasOwnBudget } from "./catalog.ts";
import { type DeviceToolFailure, stoppedOutput } from "./result.ts";
import {
  bag,
  browserRefKey,
  carriesPage,
  computerRefSnapshot,
  type ElementFacts,
  parseBrowserSnapshot,
  parseWindowSnapshot,
  refFreshness,
  windowAfter,
} from "./snapshot.ts";
import type { FilledValue } from "./step.ts";

export interface DeviceStepRecord {
  readonly tool: string;
  readonly device_id: string;
  readonly origin: string | null;
  readonly snapshot_id: string | null;
  readonly window_id: string | null;
  readonly state_hash: string | null;
  readonly app: string | null;
  readonly refs: Readonly<Record<string, ElementFacts>> | null;
  readonly filled: readonly FilledValue[];
  readonly signature?: string | null;
  readonly uncertain?: boolean;
  readonly attempt?: string;
  readonly stalled?: boolean;
  readonly declined?: boolean;
  readonly completed?: boolean;
}

const LOOKING: ReadonlySet<string> = new Set([
  "browser_extract",
  "browser_screenshot",
  "computer_screenshot",
]);

export function latestPageStep(steps: readonly DeviceStepRecord[]): DeviceStepRecord | null {
  return steps.find((step) => !LOOKING.has(step.tool)) ?? null;
}

const REPEATABLE: ReadonlySet<string> = new Set(["browser_open", "browser_press", "browser_fill"]);
export const STALLED_LIMIT = 3;

function pressed(input: Record<string, unknown>): unknown {
  if (input.action === "key") return input.key ?? null;
  return input.action === "scroll" ? (input.direction ?? null) : null;
}

export function attemptKey(
  spec: Pick<DeviceToolSpec, "name">,
  input: Record<string, unknown>,
  element: ElementFacts | null,
): string | null {
  if (!REPEATABLE.has(spec.name)) return null;
  return JSON.stringify([
    spec.name,
    input.url ?? null,
    input.action ?? input.mode ?? null,
    spec.name === "browser_press" ? pressed(input) : (input.text ?? input.values ?? null),
    element?.role ?? null,
    element?.name ?? null,
    element?.href ?? null,
  ]);
}

export function handoverDeclined(
  steps: readonly DeviceStepRecord[],
  tool: string,
  website: string | null,
): boolean {
  return steps.some(
    (step) => step.tool === tool && step.declined === true && step.origin === website,
  );
}

export function pageWasOpened(steps: readonly DeviceStepRecord[]): boolean {
  return steps.some((step) => step.origin !== null);
}

export function isStuck(steps: readonly DeviceStepRecord[], attempt: string | null): boolean {
  if (attempt === null) return false;
  const handed = steps.findIndex((step) => step.tool === "browser_handover" && !step.declined);
  const acting = (handed === -1 ? steps : steps.slice(0, handed))
    .filter((step) => step.attempt !== undefined)
    .slice(0, STALLED_LIMIT);
  return (
    acting.length === STALLED_LIMIT &&
    acting.every((step) => step.stalled === true && step.attempt === attempt)
  );
}

export interface Resolved {
  readonly element: ElementFacts | null;
  readonly page_origin: string | null;
  readonly app: string | null;
  readonly window_id: string | null;
  readonly state_hash: string | null;
  readonly ref: string | null;
}

type Input = Record<string, unknown>;

function text(input: Input, key: string): string | null {
  const value = input[key];
  return typeof value === "string" ? value : null;
}

function needsBrowserRef(spec: DeviceToolSpec, input: Input): boolean {
  if (spec.name === "browser_fill") return true;
  if (spec.name === "browser_press") return input.action === "click";
  return spec.name === "browser_extract" && text(input, "ref") !== null;
}

function snapshotOf(
  latest: DeviceStepRecord | null,
  requested: string | null,
): DeviceStepRecord | DeviceToolFailure {
  const freshness = refFreshness(latest, requested);
  return freshness.fresh ? freshness.snapshot : stoppedOutput(freshness.reason);
}

export function resolveRef(
  spec: DeviceToolSpec,
  input: Input,
  steps: readonly DeviceStepRecord[],
): Resolved | DeviceToolFailure {
  const latest = latestPageStep(steps);
  const empty: Resolved = {
    element: null,
    page_origin: latest?.origin ?? null,
    app: latest?.app ?? null,
    window_id: latest?.window_id ?? null,
    state_hash: null,
    ref: null,
  };
  if (spec.capability === "browser") {
    if (!needsBrowserRef(spec, input)) return empty;
    const page = snapshotOf(latest, text(input, "snapshot_id"));
    if ("ok" in page) return page;
    const ref = browserRefKey(String(input.ref));
    const element = page.refs?.[ref];
    return element ? { ...empty, element, ref } : stoppedOutput("unknown_ref");
  }
  if (spec.ref === null) return empty;
  if (spec.name === "computer_key") {
    const window = snapshotOf(latest, latest?.snapshot_id ?? null);
    if ("ok" in window) return window;
    if (window.window_id !== input.window_id) return stoppedOutput("other_snapshot");
    return { ...empty, state_hash: window.state_hash };
  }
  const ref = String(input.ref);
  const window = snapshotOf(latest, computerRefSnapshot(ref));
  if ("ok" in window) return window;
  const element = window.refs?.[ref];
  return element
    ? { ...empty, element, ref, state_hash: window.state_hash }
    : stoppedOutput("unknown_ref");
}

const FILLING: ReadonlySet<string> = new Set([
  "browser_fill",
  "computer_type",
  "computer_set_value",
  "computer_select",
]);

export function filledBy(
  spec: DeviceToolSpec,
  input: Input,
  element: ElementFacts | null,
): FilledValue[] {
  if (!FILLING.has(spec.name)) return [];
  const field = element?.name ?? null;
  const values = Array.isArray(input.values)
    ? input.values.map(String)
    : [text(input, "text") ?? text(input, "value") ?? text(input, "option") ?? ""];
  return values.filter((value) => value.length > 0).map((value) => ({ field, value }));
}

export function filledValues(steps: readonly DeviceStepRecord[]): FilledValue[] {
  const settled = steps.findIndex(
    (step) =>
      step.completed === true || (step.tool.endsWith("_handover") && step.declined !== true),
  );
  return steps.flatMap((step, index) =>
    settled !== -1 && index >= settled
      ? (step.filled ?? []).map((entry) => ({ ...entry, settled: true }))
      : (step.filled ?? []),
  );
}

export function stepRecord(
  p: {
    readonly tool: string;
    readonly device_id: string;
    readonly filled: readonly FilledValue[];
    readonly step_signature?: string | null;
    readonly attempt?: string;
    readonly stalled?: boolean;
    readonly completed?: boolean;
  },
  output: unknown,
  call_id: string,
  uncertain = false,
): DeviceStepRecord {
  const step = bag(bag(output).step);
  const base: DeviceStepRecord = {
    tool: p.tool,
    device_id: p.device_id,
    origin: text(step, "origin"),
    snapshot_id: null,
    window_id: null,
    state_hash: null,
    app: null,
    refs: null,
    filled: p.filled,
    ...(p.step_signature ? { signature: p.step_signature, uncertain } : {}),
    ...(p.step_signature && p.completed === true && !uncertain ? { completed: true } : {}),
    ...(p.attempt ? { attempt: p.attempt, stalled: p.stalled === true } : {}),
  };
  if (
    p.tool === "browser_snapshot" ||
    (p.tool.startsWith("browser_") && hasOwnBudget(p.tool) && carriesPage(output))
  ) {
    const page = parseBrowserSnapshot(output);
    return { ...base, origin: page.origin, snapshot_id: call_id, refs: page.refs };
  }
  if (!p.tool.startsWith("computer_") || !hasOwnBudget(p.tool)) return base;
  const window = p.tool === "computer_snapshot" ? parseWindowSnapshot(output) : windowAfter(output);
  return window
    ? {
        ...base,
        snapshot_id: window.snapshot_id,
        window_id: window.window_id,
        state_hash: window.state_hash,
        app: window.app,
        refs: window.refs,
      }
    : base;
}

export function uncertainSignatures(steps: readonly DeviceStepRecord[]): ReadonlySet<string> {
  return new Set(
    steps.flatMap((step) =>
      step.uncertain === true && typeof step.signature === "string" ? [step.signature] : [],
    ),
  );
}

export function sameElement(a: ElementFacts | null, b: ElementFacts | undefined): boolean {
  return (
    a !== null &&
    b !== undefined &&
    a.role === b.role &&
    a.name === b.name &&
    (a.href ?? null) === (b.href ?? null)
  );
}
