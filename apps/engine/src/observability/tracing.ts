import { OpenTelemetry } from "@ai-sdk/otel";
import { context, propagation, type Tracer, trace } from "@opentelemetry/api";
import type { SpanExporter } from "@opentelemetry/sdk-trace";
import { registerTelemetry } from "ai";
import { getConfig } from "../config/loader.ts";
import { logger } from "../logging/index.ts";

export function langfuseEnrich(options: {
  runtimeContext: Record<string, unknown> | undefined;
}): Record<string, string> | undefined {
  const rc = options.runtimeContext;
  if (!rc) return undefined;
  const attrs: Record<string, string> = {};
  if (rc.conversation_id) attrs["langfuse.session.id"] = String(rc.conversation_id);
  if (rc.tenant_id) attrs["langfuse.trace.metadata.tenant_id"] = String(rc.tenant_id);
  if (rc.provider) attrs["langfuse.trace.metadata.provider"] = String(rc.provider);
  if (rc.model) attrs["langfuse.trace.metadata.model"] = String(rc.model);
  return Object.keys(attrs).length > 0 ? attrs : undefined;
}

export function toolSpanAttributes(p: {
  rule?: string;
  mode?: string;
  duration_ms?: number;
}): Record<string, string | number> {
  const attrs: Record<string, string | number> = {};
  if (p.rule !== undefined) attrs["tool_policy.rule"] = p.rule;
  if (p.mode !== undefined) attrs["tool_policy.mode"] = p.mode;
  if (p.duration_ms !== undefined && Number.isFinite(p.duration_ms)) {
    attrs["tool.duration_ms"] = Math.round(p.duration_ms);
  }
  return attrs;
}

export function enrichActiveSpan(attrs: Record<string, string | number>): void {
  if (Object.keys(attrs).length === 0) return;
  try {
    trace.getActiveSpan()?.setAttributes(attrs);
  } catch (err) {
    logger.debug({
      module: "observability",
      action: "tracing.enrich_failed",
      msg: "active span attribute write threw — ignoring",
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

const currentAiTracer: Tracer = {
  startSpan: (...args) => trace.getTracer("gen_ai").startSpan(...args),
  get startActiveSpan() {
    const tracer = trace.getTracer("gen_ai");
    return tracer.startActiveSpan.bind(tracer);
  },
};

let telemetryIntegrationRegistered = false;
function ensureTelemetryIntegration(): void {
  if (telemetryIntegrationRegistered) return;
  registerTelemetry(
    new OpenTelemetry({
      tracer: currentAiTracer,
      enrichSpan: langfuseEnrich,
      usage: true,
      providerMetadata: true,
    }),
  );
  telemetryIntegrationRegistered = true;
}

interface TracingState {
  started: boolean;
  active: boolean;
  shutdown?: () => Promise<void>;
}

const state: TracingState = { started: false, active: false };

let tracingOperations: Promise<void> = Promise.resolve();
let tracingClosing = false;
let tracingClosed: Promise<void> | null = null;
const pendingShutdowns = new Set<Promise<void>>();
const shutdownOperations = new WeakMap<() => Promise<void>, Promise<void>>();
const shutdownFailures: unknown[] = [];

function serializeTracing<T>(operation: () => Promise<T>): Promise<T> {
  const result = tracingOperations.then(operation);
  tracingOperations = result.then(
    () => {},
    () => {},
  );
  return result;
}

function trackTracingShutdown(operation: () => Promise<void>): Promise<void> {
  const existing = shutdownOperations.get(operation);
  if (existing) return existing;
  const task = Promise.resolve().then(operation);
  shutdownOperations.set(operation, task);
  pendingShutdowns.add(task);
  void task.then(
    () => pendingShutdowns.delete(task),
    (error: unknown) => {
      pendingShutdowns.delete(task);
      shutdownFailures.push(error);
    },
  );
  return task;
}

export function startTracing(): Promise<() => Promise<void>> {
  return serializeTracing(async () => {
    if (tracingClosing) throw new Error("tracing_stopping");
    await startTracingNow();
    return shutdownTracing;
  });
}

export function reconfigureTracing(): Promise<void> {
  return serializeTracing(async () => {
    if (tracingClosing) throw new Error("tracing_stopping");
    await reconfigureTracingNow();
  });
}

function shutdownTracing(): Promise<void> {
  if (tracingClosed) return tracingClosed;
  tracingClosing = true;
  tracingClosed = serializeTracing(async () => {
    if (state.shutdown) void trackTracingShutdown(state.shutdown);
    state.started = false;
    state.active = false;
    delete state.shutdown;
    while (pendingShutdowns.size > 0) await Promise.allSettled([...pendingShutdowns]);
    if (shutdownFailures.length > 0) throw new Error("tracing_shutdown_failed");
  });
  return tracingClosed;
}

async function startTracingNow(): Promise<() => Promise<void>> {
  if (state.started) {
    return state.shutdown ?? (async () => {});
  }
  state.started = true;

  const cfg = getConfig().observability;
  const otlpEndpoint = cfg.otlp.endpoint || undefined;
  const langfuseKey = cfg.langfuse.secret_key || undefined;
  if (!otlpEndpoint && !langfuseKey) {
    logger.info({
      module: "observability",
      action: "tracing.disabled",
      msg: "no OTel exporter configured — skipping tracer bootstrap",
    });
    state.active = false;
    const noop = async () => {};
    state.shutdown = noop;
    return noop;
  }

  const [{ NodeSDK }, { BatchSpanProcessor }, { OTLPTraceExporter }] = await Promise.all([
    import("@opentelemetry/sdk-node"),
    import("@opentelemetry/sdk-trace"),
    import("@opentelemetry/exporter-trace-otlp-http"),
  ]);

  const exporters: SpanExporter[] = [];
  if (otlpEndpoint) {
    exporters.push(new OTLPTraceExporter({ url: otlpEndpoint }));
  }
  if (langfuseKey) {
    const publicKey = cfg.langfuse.public_key || undefined;
    if (!publicKey) {
      logger.warn({
        module: "observability",
        action: "tracing.langfuse_public_key_missing",
        msg: "observability.langfuse.secret_key set without public_key — Langfuse OTLP needs both; skipping Langfuse exporter",
      });
    } else {
      const host = cfg.langfuse.host || "https://cloud.langfuse.com";
      const auth = Buffer.from(`${publicKey}:${langfuseKey}`).toString("base64");
      exporters.push(
        new OTLPTraceExporter({
          url: `${host.replace(/\/$/, "")}/api/public/otel/v1/traces`,
          headers: {
            Authorization: `Basic ${auth}`,
            "x-langfuse-ingestion-version": "4",
          },
        }),
      );
    }
  }

  if (exporters.length === 0) {
    logger.info({
      module: "observability",
      action: "tracing.disabled",
      msg: "no usable OTel exporter after config resolution — skipping tracer bootstrap",
    });
    state.active = false;
    const noop = async () => {};
    state.shutdown = noop;
    return noop;
  }

  const sdk = new NodeSDK({
    serviceName: cfg.otlp.service_name || "subkit-engine",
    spanProcessors: exporters.map((exporter) => new BatchSpanProcessor({ exporter })),
  });

  try {
    sdk.start();
    ensureTelemetryIntegration();
    state.active = true;
    logger.info({
      module: "observability",
      action: "tracing.started",
      msg: "OpenTelemetry tracer started",
      exporters: {
        otlp: Boolean(otlpEndpoint),
        langfuse: Boolean(langfuseKey),
      },
    });
  } catch (err) {
    logger.warn({
      module: "observability",
      action: "tracing.start_failed",
      msg: "OpenTelemetry tracer failed to start — continuing without tracing",
      error: err instanceof Error ? err.message : String(err),
    });
    state.active = false;
    const noop = async () => {};
    state.shutdown = noop;
    return noop;
  }

  const shutdown = async (): Promise<void> => {
    trace.disable();
    context.disable();
    propagation.disable();
    try {
      await sdk.shutdown();
    } catch (err) {
      logger.warn({
        module: "observability",
        action: "tracing.shutdown_failed",
        msg: "OpenTelemetry tracer shutdown failed",
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  };
  state.shutdown = shutdown;
  return shutdown;
}

export function isTracingStarted(): boolean {
  return state.started;
}

export function isTracingActive(): boolean {
  return state.active;
}

let _throwOnNextReconfigureForTests = false;
export function _failNextReconfigureForTests(): void {
  _throwOnNextReconfigureForTests = true;
}
export function _clearReconfigureFailureForTests(): void {
  _throwOnNextReconfigureForTests = false;
}
export function _resetTracingForTests(): void {
  state.started = false;
  state.active = false;
  delete state.shutdown;
  tracingOperations = Promise.resolve();
  tracingClosing = false;
  tracingClosed = null;
  pendingShutdowns.clear();
  shutdownFailures.length = 0;
  _throwOnNextReconfigureForTests = false;
}

const RECONFIGURE_SHUTDOWN_TIMEOUT_MS = 5_000;

async function awaitWithTimeout(
  promise: Promise<unknown>,
  timeoutMs: number,
  onTimeout: () => void,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  try {
    const winner = await Promise.race([promise.then(() => "ok" as const), timeoutPromise]);
    if (winner === "timeout") onTimeout();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function reconfigureTracingNow(): Promise<void> {
  if (_throwOnNextReconfigureForTests) {
    _throwOnNextReconfigureForTests = false;
    throw new Error("forced reconfigure failure (test seam)");
  }
  const prev = state.shutdown;
  state.started = false;
  state.active = false;
  delete state.shutdown;
  if (prev) {
    await awaitWithTimeout(
      trackTracingShutdown(prev).catch((err) => {
        logger.warn({
          module: "observability",
          action: "tracing.reconfigure_shutdown_failed",
          msg: "tracing shutdown during reconfigure failed (continuing)",
          error: err instanceof Error ? err.message : String(err),
        });
      }),
      RECONFIGURE_SHUTDOWN_TIMEOUT_MS,
      () => {
        logger.warn({
          module: "observability",
          action: "tracing.reconfigure_shutdown_timeout",
          msg: `tracing shutdown exceeded ${RECONFIGURE_SHUTDOWN_TIMEOUT_MS}ms; continuing with re-init`,
        });
      },
    );
  }
  await startTracingNow();
  logger.info({
    module: "observability",
    action: "tracing.reconfigured",
    msg: "OpenTelemetry tracer reconfigured from settings.changed",
  });
}
