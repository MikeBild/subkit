import { questionClass } from "@shared/typed-reply.ts";
import type { Executor } from "../db/index.ts";
import { draftGoal } from "./authoring-spec.ts";
import { answersSinceLastAuthoring } from "./persistence/resolved-answers.ts";
import type { WorkflowDraftDocument } from "./types.ts";

const AUTHORING_TOOLS = ["author_workflow"];
const ANSWER_TOOLS = ["ask_user_choice", "ask_user_multi", "ask_user_text", "ask_user_form"];
const ANSWER_LIMIT = 10;
const ANSWER_TEXT_MAX = 300;

export interface CurrentRequirement {
  goal: string | null;
  confirmed: boolean;
  answers: string[];
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function clip(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > ANSWER_TEXT_MAX ? `${trimmed.slice(0, ANSWER_TEXT_MAX)}…` : trimmed;
}

function optionLabel(input: Record<string, unknown>, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const options = Array.isArray(input.options) ? input.options : [];
  for (const option of options) {
    const entry = record(option);
    if (entry?.value === value) return typeof entry.label === "string" ? entry.label : value;
  }
  return value;
}

function answerText(toolName: string, input: unknown, output: unknown): string | null {
  const question = record(input) ?? {};
  const answer = record(output);
  if (!answer) return null;
  switch (toolName) {
    case "ask_user_choice":
      return optionLabel(question, answer.value);
    case "ask_user_multi": {
      const values = Array.isArray(answer.values) ? answer.values : [];
      const labels = values.flatMap((value) => optionLabel(question, value) ?? []);
      return labels.length > 0 ? labels.join(", ") : null;
    }
    case "ask_user_text":
      return typeof answer.text === "string" && answer.text.trim() ? answer.text : null;
    case "ask_user_form": {
      const parts = Object.entries(answer).flatMap(([key, value]) =>
        typeof value === "string" || typeof value === "number" || typeof value === "boolean"
          ? [`${key}: ${String(value)}`]
          : [],
      );
      return parts.length > 0 ? parts.join("; ") : null;
    }
    default:
      return null;
  }
}

export function describedAnswer(row: {
  tool_name: string;
  summary: string;
  input: unknown;
  output: unknown;
}): string | null {
  if (questionClass({ tool_name: row.tool_name, input: row.input }) !== "typed") return null;
  const answer = answerText(row.tool_name, row.input, row.output);
  if (!answer) return null;
  const question = record(row.input)?.question;
  const asked = typeof question === "string" && question.trim() ? question : row.summary;
  return `${clip(asked)} → ${clip(answer)}`;
}

export function requirementWithAnswers(
  goal: { goal: string | null; confirmed: boolean },
  answers: readonly string[],
): CurrentRequirement {
  if (answers.length === 0) return { ...goal, answers: [] };
  const lines = answers.map((answer) => `- ${answer}`).join("\n");
  const base = goal.goal ? `${goal.goal}\n\n` : "";
  return {
    goal: `${base}Answers the person gave after this goal was recorded (they take precedence):\n${lines}`,
    confirmed: goal.confirmed,
    answers: [...answers],
  };
}

export async function currentRequirement(
  db: Executor,
  scope: { tenant_id: string; conversation_id: string | null | undefined },
  workflow: WorkflowDraftDocument | null | undefined,
): Promise<CurrentRequirement> {
  const goal = draftGoal(workflow);
  if (!scope.conversation_id) return { goal: goal.goal, confirmed: goal.confirmed, answers: [] };
  const rows = await answersSinceLastAuthoring(
    db,
    { tenant_id: scope.tenant_id, conversation_id: scope.conversation_id },
    { authoring_tools: AUTHORING_TOOLS, answer_tools: ANSWER_TOOLS, limit: ANSWER_LIMIT },
  );
  const answers = rows.flatMap((row) => describedAnswer(row) ?? []);
  return requirementWithAnswers(goal, answers);
}
