import type { ToolPart } from "@/components/ai-elements/tool";
import { noteResultOf } from "@/features/notes";
import {
  isWorkflowRunTool,
  liveRunExecutionId,
  workflowResultLink,
  workflowRunKind,
} from "@/lib/tool-presentation";
import { isQuestionTool } from "./choice";
import { didNotRun } from "./labels";
import { chatJudgeFindings, chatSensitivePreview } from "./preview-cards";
import { chatReauth } from "./reauth";
import { abstained } from "./run-approval";
import { chatSensitiveTestRun } from "./test-run";
import { toolNameOf, toolPartVerdict } from "./tool-parts";
import type { TranscriptGroup } from "./transcript";

export type ToolRole = "card" | "receipt" | "step" | "step-with-result";

export interface ToolRoleContext {
  pendingToolCallIds: ReadonlySet<string>;
  liveReviews: ReadonlySet<string>;
  origin: string;
  /** Tool calls that carry the "run is waiting for your go-ahead" card. */
  runApprovals?: ReadonlySet<string>;
}

const PERSON_TOOLS = new Set(["ask_user_confirm", "review_workflow_automation"]);

/** A question card the person answers; the tool names live in model/choice. */
export function isQuestionStep(tool: ToolPart): boolean {
  return isQuestionTool(toolNameOf(tool));
}

export function asksPerson(tool: ToolPart): boolean {
  return (
    isQuestionStep(tool) ||
    PERSON_TOOLS.has(toolNameOf(tool)) ||
    tool.state === "approval-requested"
  );
}

function answered(tool: ToolPart): boolean {
  if (!isQuestionStep(tool)) return false;
  const verdict = toolPartVerdict(tool);
  return verdict.outcome !== null || verdict.confirmationState !== null;
}

export function toolRole(tool: ToolPart, ctx: ToolRoleContext): ToolRole {
  if (ctx.pendingToolCallIds.has(tool.toolCallId)) return "card";
  if (ctx.liveReviews.has(tool.toolCallId)) return "card";
  if (chatReauth(tool, ctx.origin)) return "card";
  if (noteResultOf(toolNameOf(tool), tool.state, tool.output)) return "card";
  if (chatSensitiveTestRun(tool) || chatSensitivePreview(tool) || chatJudgeFindings(tool))
    return "card";
  if (tool.state === "approval-requested") return "card";
  if (abstained(tool)) return "card";
  if (answered(tool)) return "receipt";
  if (ctx.runApprovals?.has(tool.toolCallId)) return "step-with-result";
  return hasVisibleResult(tool) ? "step-with-result" : "step";
}

export function hasVisibleResult(tool: ToolPart): boolean {
  const verdict = toolPartVerdict(tool);
  if (tool.type === "dynamic-tool" && verdict.outcome === "ok" && workflowResultLink(tool.output))
    return true;
  if (didNotRun(verdict) || !isWorkflowRunTool(toolNameOf(tool))) return false;
  return workflowRunKind(tool.output) === "live" && liveRunExecutionId(tool.output) !== null;
}

export function stepHasProblem(tool: ToolPart): boolean {
  return tool.state === "output-error" || toolPartVerdict(tool).outcome === "error";
}

export function stepIsRunning(tool: ToolPart): boolean {
  return tool.state === "input-available" || tool.state === "input-streaming";
}

export interface StepSummary {
  total: number;
  problems: number;
  running: number;
}

export function summarizeSteps(tools: readonly ToolPart[]): StepSummary {
  return {
    total: tools.length,
    problems: tools.filter(stepHasProblem).length,
    running: tools.filter(stepIsRunning).length,
  };
}

export type FoldedItem =
  | { kind: "steps"; tools: ToolPart[]; key: string }
  | { kind: "group"; group: TranscriptGroup };

interface FoldInput {
  id: string;
  role: string;
  groups: readonly TranscriptGroup[];
}

/**
 * Folds every quiet tool step between two shown elements into one step group.
 * Steps carry across assistant messages of the same turn and land right before the
 * next shown element; a turn that ends on steps keeps them after its last element.
 * Nothing is dropped: every tool appears either as a shown group or inside a fold.
 */
export function foldTranscript(
  messages: readonly FoldInput[],
  roleOf: (tool: ToolPart) => ToolRole,
): FoldedItem[][] {
  const out: FoldedItem[][] = messages.map(() => []);
  let pending: ToolPart[] = [];
  let owner = -1;
  const flushInto = (index: number) => {
    if (pending.length === 0 || index < 0) return;
    out[index]?.push({
      kind: "steps",
      tools: pending,
      key: `steps-${pending[0]?.toolCallId ?? index}`,
    });
    pending = [];
  };
  messages.forEach((message, index) => {
    if (message.role !== "assistant") {
      flushInto(owner);
      owner = -1;
    }
    for (const group of message.groups) {
      if (group.kind === "background") {
        pending.push(...group.tools);
        owner = index;
        continue;
      }
      if (group.kind === "tool") {
        const role = roleOf(group.tool);
        if (role === "step" || role === "step-with-result") {
          pending.push(group.tool);
          owner = index;
          if (role === "step") continue;
        }
      }
      flushInto(index);
      out[index]?.push({ kind: "group", group });
    }
  });
  flushInto(owner);
  return out;
}

const HANDOFF_FILLERS = [
  "Für diesen Schritt brauche ich deine Bestätigung; ausgeführt wurde noch nichts. Nächster Schritt: In der Karte bestätigen oder ablehnen.",
  "Hier fehlt noch eine Entscheidung von dir. Nächster Schritt: Wähle in der Karte eine Option, dann mache ich weiter.",
  "Hier fehlen noch Angaben von dir. Nächster Schritt: Ergänze sie in der Karte, dann mache ich weiter.",
  "Hier fehlt noch eine Antwort von dir. Nächster Schritt: Schreib sie ins Eingabefeld, dann mache ich weiter.",
  "Die Prüfung für den automatischen Betrieb ist vorbereitet; aktiviert wurde nichts. Nächster Schritt: Prüfe die Karte und entscheide dort.",
  "This step needs your confirmation; nothing has run yet. Next step: confirm or decline in the card.",
  "A decision from you is still missing. Next step: pick an option in the card and I will continue.",
  "Some details from you are still missing. Next step: fill them in the card and I will continue.",
  "An answer from you is still missing. Next step: type it in the message box and I will continue.",
  "The review for automatic operation is ready; nothing was activated. Next step: review the card and decide there.",
].map(normalize);

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The engine's hand-off line that only restates the card next to it (Slack and Telegram still need it). */
export function isHandoffFiller(text: string | null | undefined): boolean {
  return Boolean(text) && HANDOFF_FILLERS.includes(normalize(text ?? ""));
}

/**
 * Message ids whose only content is a hand-off filler while the card it points to is shown
 * in the same turn (or a question is still open in the dock).
 */
export function hiddenHandoffFillers(
  messages: readonly {
    id: string;
    role: string;
    text: string | null;
    asksPerson: boolean;
  }[],
  questionOpen: boolean,
): Set<string> {
  const hidden = new Set<string>();
  let turnAsks = false;
  for (const message of messages) {
    if (message.role === "user") {
      turnAsks = false;
      continue;
    }
    if (message.asksPerson) turnAsks = true;
    if (message.role === "assistant" && isHandoffFiller(message.text) && (turnAsks || questionOpen))
      hidden.add(message.id);
  }
  return hidden;
}
