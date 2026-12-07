import {
  CREATION_DONE_TOOLS,
  CREATION_REQUIRED_TOOL,
  type CreationKind,
  creationDelivered,
} from "../../llm/index.ts";
import { detectUserIntent } from "../intent-detector.ts";
import type { TurnEvent } from "../types.ts";
import { detectAgentAuthoringIntent, detectConnectorCreationIntent } from "./authoring-intent.ts";
import { refusedAsEarlyDestinationQuestion } from "./stop-conditions.ts";

export function creationKind(text: string | null | undefined): CreationKind | null {
  if (!text?.trim()) return null;
  const intent = detectUserIntent(text);
  if (intent.suppressExecution === true) return null;
  if (detectAgentAuthoringIntent(text)) return "agent";
  if (intent.startNewWorkflow === true) return "workflow";
  if (detectConnectorCreationIntent(text)) return "connector";
  return null;
}

export function openCreationRequest(input: {
  taskRun: boolean;
  ingestedUserMessage: string | null;
  resumedAnswer: boolean;
  latestUserText: string | null;
  earlierTools: ReadonlySet<string>;
}): CreationKind | null {
  if (input.taskRun) return null;
  if (input.ingestedUserMessage !== null) return creationKind(input.ingestedUserMessage);
  if (!input.resumedAnswer) return null;
  const kind = creationKind(input.latestUserText);
  if (kind === null) return null;
  return CREATION_DONE_TOOLS[kind].some((tool) => input.earlierTools.has(tool)) ? null : kind;
}

export function creationUnfinished(input: {
  kind: CreationKind | null;
  events: ReadonlyArray<TurnEvent>;
  paletteTools: ReadonlyArray<string>;
  pendingElicitation: boolean;
  committed: boolean;
  stopped: boolean;
  outputCut: boolean;
  budget: number;
}): boolean {
  const { kind } = input;
  if (kind === null || input.pendingElicitation || input.committed || input.stopped) return false;
  if (input.outputCut) return false;
  if (!input.paletteTools.includes(CREATION_REQUIRED_TOOL[kind])) return false;
  const tools = input.events.flatMap((event) =>
    event.type === "tool_result" && !refusedAsEarlyDestinationQuestion(event.output)
      ? [event.tool]
      : [],
  );
  if (tools.length >= input.budget) return false;
  return !creationDelivered(kind, tools);
}
