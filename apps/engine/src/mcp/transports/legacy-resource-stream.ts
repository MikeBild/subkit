export function preserveLegacyResourceNotFound(
  body: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffered = "";
  const rewrite = (event: string): string =>
    event.replace(/^data: (.+)$/m, (line, json: string) => {
      try {
        const message = JSON.parse(json) as {
          error?: { code?: number; data?: unknown };
        };
        const data = message.error?.data;
        if (
          message.error?.code === -32602 &&
          data !== null &&
          typeof data === "object" &&
          !Array.isArray(data) &&
          Object.keys(data).length === 1 &&
          typeof (data as { uri?: unknown }).uri === "string"
        ) {
          message.error.code = -32002;
          return `data: ${JSON.stringify(message)}`;
        }
      } catch {
        return line;
      }
      return line;
    });
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffered += decoder.decode(chunk, { stream: true });
        const events = buffered.split(/(\r?\n\r?\n)/);
        buffered = events.pop() ?? "";
        for (let i = 0; i < events.length; i += 2) {
          controller.enqueue(encoder.encode(rewrite(events[i] ?? "") + (events[i + 1] ?? "")));
        }
      },
      flush(controller) {
        buffered += decoder.decode();
        if (buffered) controller.enqueue(encoder.encode(rewrite(buffered)));
      },
    }),
  );
}
