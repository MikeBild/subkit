import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  type InferUIMessageChunk,
  type UIMessage,
} from "ai";
import { cardQuestion } from "../cards/model.ts";
import type { TurnEvent } from "../types.ts";

export interface SubkitUIDataTypes {
  [key: string]: unknown;
  card: Record<string, unknown>;
  surface: Record<string, unknown>;
  activity: Record<string, unknown>;
}

export type SubkitUIMessage = UIMessage<unknown, SubkitUIDataTypes>;
export type SubkitUIChunk = InferUIMessageChunk<SubkitUIMessage>;

export const UI_MESSAGE_STREAM_FORMAT = "ui-message";

export interface UiMessageAdapter {
  push(event: TurnEvent): SubkitUIChunk[];
  finish(): SubkitUIChunk[];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function createUiMessageAdapter(messageId: string): UiMessageAdapter {
  let started = false;
  let finished = false;
  let textIndex = 0;
  let openText: string | null = null;
  const tools = new Map<string, string>();

  const start = (): SubkitUIChunk[] => {
    if (started) return [];
    started = true;
    return [{ type: "start", messageId }];
  };
  const closeText = (): SubkitUIChunk[] => {
    if (openText === null) return [];
    const id = openText;
    openText = null;
    return [{ type: "text-end", id }];
  };

  const map = (event: TurnEvent): SubkitUIChunk[] => {
    switch (event.type) {
      case "text_delta": {
        const chunks: SubkitUIChunk[] = [];
        if (openText === null) {
          openText = `${messageId}-text-${textIndex++}`;
          chunks.push({ type: "text-start", id: openText });
        }
        chunks.push({ type: "text-delta", id: openText, delta: event.text });
        return chunks;
      }
      case "tool_call_start":
        tools.set(event.call_id, event.tool);
        return [
          ...closeText(),
          {
            type: "tool-input-start",
            toolCallId: event.call_id,
            toolName: event.tool,
            dynamic: true,
          },
        ];
      case "tool_call_end":
        return [
          {
            type: "tool-input-available",
            toolCallId: event.call_id,
            toolName: tools.get(event.call_id) ?? "tool",
            input: event.input,
            dynamic: true,
          },
        ];
      case "tool_result":
        return [
          {
            type: "tool-output-available",
            toolCallId: event.call_id,
            output: event.output,
            dynamic: true,
          },
        ];
      case "data_part": {
        const payload = record(event.payload);
        const id = typeof payload.id === "string" ? payload.id : undefined;
        if (event.data_type === "card")
          return [{ type: "data-card", ...(id ? { id } : {}), data: payload }];
        if (event.data_type === "surface") {
          const surfaceId = typeof payload.surfaceId === "string" ? payload.surfaceId : id;
          return [{ type: "data-surface", ...(surfaceId ? { id: surfaceId } : {}), data: payload }];
        }
        return [];
      }
      case "elicit_request":
        return [
          ...closeText(),
          {
            type: "data-card",
            id: event.elicitation_id,
            data: {
              id: event.elicitation_id,
              state: "open",
              tool_name: event.tool_name,
              question: cardQuestion(event.input, event.summary),
              summary: event.summary,
              input: event.input,
              ...(event.tool_call_id ? { tool_call_id: event.tool_call_id } : {}),
            },
          },
        ];
      case "activity": {
        const { type: _type, ...data } = event;
        return [{ type: "data-activity", id: "activity", data, transient: true }];
      }
      case "completed":
        return finishChunks();
      case "message":
      case "tool_log":
      case "tool_call_delta":
      case "validation_error":
      case "committed":
      case "diff":
      case "next_suggestion":
      case "citations":
        return [];
    }
  };

  const finishChunks = (): SubkitUIChunk[] => {
    if (finished) return [];
    finished = true;
    return [...start(), ...closeText(), { type: "finish" }];
  };

  return {
    push(event) {
      const mapped = map(event);
      return mapped.length === 0 || mapped[0]?.type === "start" ? mapped : [...start(), ...mapped];
    },
    finish: finishChunks,
  };
}

export function uiMessageStreamOf(
  messageId: string,
  events: Iterable<TurnEvent>,
): ReadableStream<SubkitUIChunk> {
  return createUIMessageStream<SubkitUIMessage>({
    execute: ({ writer }) => {
      const adapter = createUiMessageAdapter(messageId);
      for (const event of events) for (const chunk of adapter.push(event)) writer.write(chunk);
      for (const chunk of adapter.finish()) writer.write(chunk);
    },
  });
}

export function uiMessageStreamResponse(messageId: string, events: Iterable<TurnEvent>): Response {
  return createUIMessageStreamResponse({ stream: uiMessageStreamOf(messageId, events) });
}
