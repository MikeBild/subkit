import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { trace } from "@opentelemetry/api";
import { generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { _resetConfigForTests, loadConfig } from "../../config/loader.ts";
import { withTestEnv } from "../../test-helpers/determinism/env.ts";
import { _resetTracingForTests, reconfigureTracing, startTracing } from "../tracing.ts";

interface ExportedSpan {
  name: string;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
}

test("model spans reach both exporters in the request trace after repeated reconfiguration", async () => {
  const batches: { path: string; authorization: string | null; spans: ExportedSpan[] }[] = [];
  const receiver = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const batch = await request.json();
      const spans = batch.resourceSpans.flatMap(
        (resource: { scopeSpans: { spans: ExportedSpan[] }[] }) =>
          resource.scopeSpans.flatMap((scope) => scope.spans),
      );
      batches.push({
        path: new URL(request.url).pathname,
        authorization: request.headers.get("authorization"),
        spans,
      });
      return Response.json({});
    },
  });
  const directory = await mkdtemp(join(tmpdir(), "subkit-otel-"));
  const configPathOverride = join(directory, "config.json");
  const host = receiver.url.origin;
  await writeFile(
    configPathOverride,
    JSON.stringify({
      observability: {
        otlp: { endpoint: `${host}/traces` },
        langfuse: { host, public_key: "public-test", secret_key: "secret-test" },
      },
    }),
  );
  _resetConfigForTests();
  _resetTracingForTests();
  const env = withTestEnv({
    OTEL_METRICS_EXPORTER: "none",
    OTEL_LOGS_EXPORTER: "none",
    OTEL_NODE_RESOURCE_DETECTORS: "env",
  });
  let close: (() => Promise<void>) | undefined;
  try {
    await loadConfig({
      configPathOverride,
      env: { NODE_ENV: "test", DATABASE_URL: "postgres://fixture" },
    });
    close = await startTracing();
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text: "ok" }],
        warnings: [],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
      }),
    });
    for (let run = 0; run < 3; run++) {
      await trace.getTracer("test").startActiveSpan(`request-${run}`, async (span) => {
        try {
          await generateText({ model, prompt: "test", telemetry: { isEnabled: true } });
        } finally {
          span.end();
        }
      });
      if (run < 2) await reconfigureTracing();
    }
    await close();
    for (const path of ["/traces", "/api/public/otel/v1/traces"]) {
      const received = batches.filter((batch) => batch.path === path);
      expect(received.length).toBeGreaterThan(0);
      for (const batch of received)
        expect(batch.authorization).toBe(
          path === "/traces"
            ? null
            : `Basic ${Buffer.from("public-test:secret-test").toString("base64")}`,
        );
      const spans = received.flatMap((batch) => batch.spans);
      for (let run = 0; run < 3; run++) {
        const root = spans.find((span) => span.name === `request-${run}`);
        expect(root).toBeDefined();
        expect(
          spans.some(
            (span) => span.traceId === root?.traceId && span.parentSpanId === root?.spanId,
          ),
        ).toBe(true);
      }
    }
  } finally {
    await close?.();
    env.restore();
    receiver.stop(true);
    _resetConfigForTests();
    _resetTracingForTests();
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
