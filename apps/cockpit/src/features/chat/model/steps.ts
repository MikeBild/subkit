import { HANDOFF_CARD_LINES } from "@shared/i18n/handoff-card-lines.ts";
import type { ToolPart } from "@/components/ai-elements/tool";
import { noteResultOf } from "@/features/notes";
import {
  type FailedCall,
  failedCall,
  isWorkflowRunTool,
  liveRunExecutionId,
  SAVE_TASK_TOOL,
  workflowResultLink,
  workflowRunKind,
} from "@/lib/tool-presentation";
import { isQuestionTool } from "./choice";
import { expiredRequest } from "./expired-request";
import { didNotRun } from "./labels";
import { chatJudgeFindings, chatPreviewOutput, chatSensitivePreview } from "./preview-cards";
import { chatReauth } from "./reauth";
import { abstained } from "./run-approval";
import { outputWasStopped } from "./stopped-output";
import { chatSensitiveTestRun } from "./test-run";
import { toolNameOf, toolPartVerdict } from "./tool-parts";
import type { TranscriptGroup } from "./transcript";

export type ToolRole = "card" | "receipt" | "step" | "step-with-result";

export interface ToolRoleContext {
  pendingToolCallIds: ReadonlySet<string>;
  liveReviews: ReadonlySet<string>;
  origin: string;
  runApprovals?: ReadonlySet<string>;
  askAgainCallId?: string | null;
}

export function isQuestionStep(tool: ToolPart): boolean {
  if (!isQuestionTool(toolNameOf(tool))) return false;
  const input = tool.input as { kind?: unknown } | undefined;
  return input?.kind !== "support_report";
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
  if (ctx.askAgainCallId === tool.toolCallId) return "card";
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
  if (chatPreviewOutput(tool)) return true;
  if (didNotRun(verdict) || !isWorkflowRunTool(toolNameOf(tool))) return false;
  return workflowRunKind(tool.output) === "live" && liveRunExecutionId(tool.output) !== null;
}

export function stepWasStopped(tool: ToolPart): boolean {
  return outputWasStopped(tool.output);
}

export function stepHasProblem(tool: ToolPart): boolean {
  if (stepWasStopped(tool)) return false;
  return tool.state === "output-error" || toolPartVerdict(tool).outcome === "error";
}

export function stepIsRunning(tool: ToolPart): boolean {
  return tool.state === "input-available" || tool.state === "input-streaming";
}

export interface StepSummary {
  total: number;
  problems: number;
  stopped: number;
  running: number;
}

export function summarizeSteps(tools: readonly ToolPart[]): StepSummary {
  return {
    total: tools.length,
    problems: tools.filter(stepHasProblem).length,
    stopped: tools.filter(stepWasStopped).length,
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

export function silentPart(group: TranscriptGroup): boolean {
  if (group.kind !== "part") return false;
  const part = group.part;
  if (!part || typeof part !== "object") return false;
  const record = part as { type?: unknown; text?: unknown };
  if (record.type !== "text" || typeof record.text !== "string") return false;
  return !record.text.trim() || isHandoffFiller(record.text);
}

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
    if (message.role !== "assistant" && message.role !== "tool") {
      flushInto(owner);
      owner = -1;
    }
    for (const group of message.groups) {
      if (silentPart(group)) continue;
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

const HANDOFF_FILLERS = Object.values(HANDOFF_CARD_LINES)
  .flatMap((lines) => Object.values(lines))
  .map(normalize);

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function isHandoffFiller(text: string | null | undefined): boolean {
  return Boolean(text) && HANDOFF_FILLERS.includes(normalize(text ?? ""));
}

export function hiddenHandoffFillers(
  messages: readonly { id: string; role: string; text: string | null }[],
): Set<string> {
  return new Set(
    messages
      .filter((message) => message.role === "assistant" && isHandoffFiller(message.text))
      .map((message) => message.id),
  );
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function declinedFinalCard(tool: ToolPart): boolean {
  const name = toolNameOf(tool);
  if (name === "save_workflow_draft") return true;
  if (name !== "ask_user_confirm") return false;
  const input = recordOf(tool.input);
  return (
    input?.kind === "save_workflow_draft" ||
    recordOf(input?.commit_intent)?.kind === "save_workflow_draft"
  );
}

export function declinedSave(tool: ToolPart): boolean {
  return toolNameOf(tool).startsWith("save_") || declinedFinalCard(tool);
}

export function declinedRetryKey(
  tool: ToolPart,
): "chat.declined.runPrompt" | "chat.declined.prompt" {
  return declinedFinalCard(tool) ? "chat.declined.runPrompt" : "chat.declined.prompt";
}

export function unsavedTask(
  messages: readonly { role: string; groups: readonly TranscriptGroup[] }[],
): FailedCall | null {
  let save: ToolPart | null = null;
  for (const message of messages) {
    if (message.role === "user") save = null;
    for (const group of message.groups)
      if (group.kind === "tool" && toolNameOf(group.tool) === SAVE_TASK_TOOL) save = group.tool;
  }
  return save && stepHasProblem(save) ? failedCall(SAVE_TASK_TOOL, save.output) : null;
}

export function declinedTail(
  messages: readonly { role: string; groups: readonly TranscriptGroup[] }[],
): ToolPart | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role === "tool") continue;
    if (message.role !== "assistant") return null;
    for (let at = message.groups.length - 1; at >= 0; at -= 1) {
      const group = message.groups[at];
      if (!group || silentPart(group)) continue;
      if (group.kind === "part") {
        if (typeof (group.part as { text?: unknown } | null)?.text === "string") return null;
        continue;
      }
      const tool = group.kind === "tool" ? group.tool : group.tools.at(-1);
      if (!tool) continue;
      const question = isQuestionStep(tool) && toolNameOf(tool) !== "ask_user_confirm";
      return didNotRun(toolPartVerdict(tool)) && !question && !expiredRequest(tool) ? tool : null;
    }
  }
  return null;
}
