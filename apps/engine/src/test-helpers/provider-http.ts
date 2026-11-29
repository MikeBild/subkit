const PROVIDER_HOSTS = new Set([
  "api.anthropic.com",
  "api.openai.com",
  "generativelanguage.googleapis.com",
]);

export interface ProviderCall {
  url: string;
  headers: Record<string, string>;
}

export function anthropicAnswer(model = "claude-haiku-4-5"): Response {
  return Response.json({
    id: "msg_fixture",
    type: "message",
    role: "assistant",
    model,
    content: [{ type: "text", text: "OK" }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 3, output_tokens: 1 },
  });
}

export async function anthropicStreamAnswer(model: string, text: string): Promise<Response> {
  const message = await anthropicAnswer(model).json();
  const events = [
    {
      type: "message_start",
      message: {
        ...message,
        content: [],
        stop_reason: null,
        usage: { input_tokens: 3, output_tokens: 0 },
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { output_tokens: 5 },
    },
    { type: "message_stop" },
  ];
  return new Response(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}

export function anthropicRefusal(status: number, type: string): Response {
  return Response.json(
    { type: "error", error: { type, message: "provider fixture refusal" } },
    { status },
  );
}

export function stubProviderHttp(
  respond: (call: ProviderCall, request: Request) => Response | Promise<Response>,
): {
  calls: ProviderCall[];
  restore(): void;
} {
  const original = globalThis.fetch;
  const calls: ProviderCall[] = [];
  const stubbed = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const host = request.headers.get("host")?.replace(/:\d+$/, "") ?? new URL(request.url).hostname;
    if (!PROVIDER_HOSTS.has(host)) return original(input, init);
    const call = { url: request.url, headers: Object.fromEntries(request.headers.entries()) };
    calls.push(call);
    return respond(call, request);
  };
  globalThis.fetch = Object.assign(stubbed, original) as typeof fetch; // global-fetch-allowed: HTTP-level tests reach the provider from the server's own request context; only the three provider hosts are intercepted and restore() puts the original back
  return {
    calls,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

export function stubWorkspaceAi(key: string, firstAnswer: string) {
  return stubProviderHttp(async (call, request) => {
    if (call.headers["x-api-key"] !== key) return anthropicRefusal(401, "authentication_error");
    const body = await request.json();
    return body.stream
      ? anthropicStreamAnswer(body.model, firstAnswer)
      : anthropicAnswer(body.model);
  });
}

export async function captureProcessOutput(run: () => Promise<void>): Promise<string> {
  const chunks: string[] = [];
  const out = process.stdout.write.bind(process.stdout);
  const err = process.stderr.write.bind(process.stderr);
  const grab = (chunk: string | Uint8Array): boolean => {
    chunks.push(typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk));
    return true;
  };
  process.stdout.write = grab as typeof process.stdout.write;
  process.stderr.write = grab as typeof process.stderr.write;
  try {
    await run();
  } finally {
    process.stdout.write = out as typeof process.stdout.write;
    process.stderr.write = err as typeof process.stderr.write;
  }
  return chunks.join("");
}
