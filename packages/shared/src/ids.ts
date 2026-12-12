import { failure, type Result, success } from "./result.ts";

declare const brand: unique symbol;

export type Brand<T, Name extends string> = T & { readonly [brand]: Name };

export type WorkflowId = Brand<string, "WorkflowId">;
export type RunId = Brand<string, "RunId">;
export type TaskId = Brand<string, "TaskId">;
export type ConversationId = Brand<string, "ConversationId">;
export type TenantId = Brand<string, "TenantId">;
export type CardId = Brand<string, "CardId">;

export type IdKind = "workflow" | "run" | "task" | "conversation" | "tenant" | "card";

export type IdError = {
  readonly kind: IdKind;
  readonly reason: "not-a-uuid";
  readonly input: string;
};

const UUID =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

const isId = <Id extends string>(value: string): value is Id => isUuid(value);

function parseId<Id extends string>(kind: IdKind, input: string): Result<Id, IdError> {
  return isId<Id>(input) ? success(input) : failure({ kind, reason: "not-a-uuid", input });
}

export const parseWorkflowId = (input: string) => parseId<WorkflowId>("workflow", input);
export const parseRunId = (input: string) => parseId<RunId>("run", input);
export const parseTaskId = (input: string) => parseId<TaskId>("task", input);
export const parseConversationId = (input: string) =>
  parseId<ConversationId>("conversation", input);
export const parseTenantId = (input: string) => parseId<TenantId>("tenant", input);
export const parseCardId = (input: string) => parseId<CardId>("card", input);

function idOrThrow<Id extends string>(kind: IdKind, input: string): Id {
  const parsed = parseId<Id>(kind, input);
  if (!parsed.ok) throw new TypeError(`Invalid ${kind} id: ${JSON.stringify(input)}`);
  return parsed.value;
}

export const workflowId = (input: string) => idOrThrow<WorkflowId>("workflow", input);
export const runId = (input: string) => idOrThrow<RunId>("run", input);
export const taskId = (input: string) => idOrThrow<TaskId>("task", input);
export const conversationId = (input: string) => idOrThrow<ConversationId>("conversation", input);
export const tenantId = (input: string) => idOrThrow<TenantId>("tenant", input);
export const cardId = (input: string) => idOrThrow<CardId>("card", input);
