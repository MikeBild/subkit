const PLACEHOLDER_HOST_RE =
  /(?<![@.\w-])(?:your[-_]?(?:host|domain|server|engine)|example)\.(?:com|io|dev|net|org)\b/gi;

interface HistoryMessage {
  readonly role: string;
  readonly content: unknown;
}

interface ToolCallEvent {
  readonly type: string;
  readonly tool?: string;
  readonly input_partial?: unknown;
}

function hostsIn(value: unknown): string[] {
  const text = typeof value === "string" ? value : (JSON.stringify(value) ?? "");
  return (text.match(PLACEHOLDER_HOST_RE) ?? []).map((host) => host.toLowerCase());
}

function openedIn(part: unknown): string[] {
  if (typeof part !== "object" || part === null) return [];
  const { type, toolName, input } = part as { type?: unknown; toolName?: unknown; input?: unknown };
  return type === "tool-call" && toolName === "browser_open" ? hostsIn(input) : [];
}

export function hostsNamedInHistory(messages: readonly HistoryMessage[]): string[] {
  const named = messages.flatMap((message) => {
    if (message.role === "user") return hostsIn(message.content);
    return message.role === "assistant" && Array.isArray(message.content)
      ? message.content.flatMap(openedIn)
      : [];
  });
  return [...new Set(named)];
}

export function hostsOpenedInTurn(events: readonly ToolCallEvent[]): string[] {
  const opened = events.flatMap((event) =>
    event.type === "tool_call_start" && event.tool === "browser_open"
      ? hostsIn(event.input_partial)
      : [],
  );
  return [...new Set(opened)];
}
