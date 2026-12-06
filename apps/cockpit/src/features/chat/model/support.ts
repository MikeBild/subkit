import { assertNever, type CardId } from "./card-flow";

export const SUPPORT_PHASES = [
  "draft",
  "sending",
  "queued",
  "sent",
  "inProgress",
  "answered",
  "failed",
] as const;
export type SupportPhase = (typeof SUPPORT_PHASES)[number];

export interface SupportFact {
  readonly label: string;
  readonly value: string;
}

export type SupportSource =
  | { readonly kind: "local" }
  | { readonly kind: "card"; readonly cardId: CardId; readonly conversationId: string };

export interface SupportReply {
  readonly text: string;
  readonly at: string | null;
}

export interface SupportDraft {
  readonly id: string;
  readonly source: SupportSource;
  readonly problem: string;
  readonly lastError: string | null;
  readonly context: readonly SupportFact[];
  readonly diagnostics: boolean;
  readonly screenshot: boolean;
  readonly editing: boolean;
  readonly phase: SupportPhase;
  readonly reply: SupportReply | null;
}

export interface SupportPrefill {
  readonly problem?: string;
  readonly lastError?: string | null;
  readonly context?: readonly SupportFact[];
}

export function newSupportDraft(id: string, prefill: SupportPrefill = {}): SupportDraft {
  const problem = prefill.problem?.trim() ?? "";
  return {
    id,
    source: { kind: "local" },
    problem,
    lastError: prefill.lastError?.trim() || null,
    context: prefill.context ?? [],
    diagnostics: true,
    screenshot: false,
    editing: problem === "",
    phase: "draft",
    reply: null,
  };
}

export type SupportToggle = "diagnostics" | "screenshot";

export type SupportEvent =
  | { readonly type: "typed"; readonly problem: string }
  | { readonly type: "toggled"; readonly chip: SupportToggle }
  | { readonly type: "editing"; readonly editing: boolean }
  | { readonly type: "send" }
  | { readonly type: "delivered" }
  | { readonly type: "queued" }
  | { readonly type: "failed" }
  | { readonly type: "progressed"; readonly phase: "sent" | "inProgress" | "answered" }
  | { readonly type: "answered"; readonly reply: SupportReply };

const ALLOWED: { readonly [K in SupportEvent["type"]]: readonly SupportPhase[] } = {
  typed: ["draft", "failed"],
  toggled: ["draft", "failed"],
  editing: ["draft", "failed"],
  send: ["draft", "failed"],
  delivered: ["sending"],
  queued: ["sending"],
  failed: ["sending"],
  progressed: ["sending", "queued", "sent", "inProgress", "answered"],
  answered: ["sending", "queued", "sent", "inProgress"],
};

const ORDER: Readonly<Record<"sent" | "inProgress" | "answered", number>> = {
  sent: 0,
  inProgress: 1,
  answered: 2,
};

function progressed(draft: SupportDraft, phase: "sent" | "inProgress" | "answered"): SupportDraft {
  const current = draft.phase;
  if (
    (current === "sent" || current === "inProgress" || current === "answered") &&
    ORDER[phase] <= ORDER[current]
  )
    return draft;
  return { ...draft, phase, editing: false };
}

export function canSendSupport(draft: SupportDraft): boolean {
  return ALLOWED.send.includes(draft.phase) && draft.problem.trim() !== "";
}

export function reduceSupport(draft: SupportDraft, event: SupportEvent): SupportDraft {
  if (!ALLOWED[event.type].includes(draft.phase)) return draft;
  switch (event.type) {
    case "typed":
      return { ...draft, problem: event.problem };
    case "toggled":
      return { ...draft, [event.chip]: !draft[event.chip] };
    case "editing":
      return { ...draft, editing: event.editing };
    case "send":
      return canSendSupport(draft) ? { ...draft, phase: "sending", editing: false } : draft;
    case "delivered":
      return { ...draft, phase: "sent" };
    case "queued":
      return { ...draft, phase: "queued" };
    case "failed":
      return { ...draft, phase: "failed" };
    case "progressed":
      return progressed(draft, event.phase);
    case "answered":
      return { ...draft, phase: "answered", reply: event.reply, editing: false };
    default:
      return assertNever(event);
  }
}

export function supportMessage(draft: SupportDraft): string {
  const lines = [draft.problem.trim()];
  if (draft.lastError) lines.push("", `Error: ${draft.lastError}`);
  if (draft.context.length > 0)
    lines.push("", ...draft.context.map((fact) => `- ${fact.label}: ${fact.value}`));
  return lines.join("\n");
}

export type SupportRailStep = "sent" | "inProgress" | "answered";
export const SUPPORT_RAIL: readonly SupportRailStep[] = ["sent", "inProgress", "answered"];

export function supportRailState(
  phase: SupportPhase,
  step: SupportRailStep,
): "done" | "active" | "pending" {
  const reached = phase === "sent" ? 0 : phase === "inProgress" ? 1 : phase === "answered" ? 2 : -1;
  const index = SUPPORT_RAIL.indexOf(step);
  if (index < reached || (phase === "answered" && index === reached)) return "done";
  return index === reached ? "active" : "pending";
}

export function supportIsOpen(phase: SupportPhase): boolean {
  return phase === "queued" || phase === "sent" || phase === "inProgress";
}
