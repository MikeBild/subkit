import { expect, test } from "bun:test";
import { preserveLegacyResourceNotFound } from "./legacy-resource-stream.ts";

test("resource misses span arbitrary byte chunks while unrelated events retain their bytes", async () => {
  for (const newline of ["\n", "\r\n"]) {
    const other = 'data: {"error":{"code":-32602,"message":"unrelated"}}';
    const miss = 'data: {"error":{"code":-32602,"data":{"uri":"file://sample/📄"}}}';
    const input = [other, "", miss, "", ""].join(newline);
    const bytes = new TextEncoder().encode(input);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    expect(await new Response(preserveLegacyResourceNotFound(stream)).text()).toBe(
      input.replace(miss, miss.replace("-32602", "-32002")),
    );
  }
});

test("cancelling a resource reply releases the original transport stream", async () => {
  let notify!: (reason: unknown) => void;
  const cancelled = new Promise<unknown>((resolve) => {
    notify = resolve;
  });
  const source = new ReadableStream<Uint8Array>({ cancel: notify });
  await preserveLegacyResourceNotFound(source).cancel("client disconnected");
  expect(await cancelled).toBe("client disconnected");
});
