import { describe, expect, test } from "bun:test";
import type { StepDef } from "../../workflows/types.ts";
import { processStepResultOutput } from "../step-runner.ts";

const REDACT_MARKER = "***REDACTED:secret_output***";

describe("declared-secret output scrub", () => {
  test("preserves declared secrets in scope while redacting the persisted step result", () => {
    const step = {
      kind: "request",
      id: "signin",
      method: "POST",
      url: "https://auth.example.test/token",
      outputs: { access_token: { secret: true }, expires_in: {} },
    } as StepDef;
    const output = { access_token: "live-token-for-next-step", expires_in: 3600 };

    const processed = processStepResultOutput(step, {
      status: "succeeded",
      retry_count: 0,
      duration_ms: 1,
      output,
    });

    expect(processed.scope_value).toBe(output);
    expect(processed.result.output).toEqual({
      access_token: REDACT_MARKER,
      expires_in: 3600,
    });
  });

  test("redacts selector raw output before it becomes a persisted summary preview", () => {
    const step = {
      kind: "request",
      id: "signin",
      method: "POST",
      url: "https://auth.example.test/token",
      data_selector: "$.expires_in",
      outputs: { access_token: { secret: true }, expires_in: {} },
    } as StepDef;

    const processed = processStepResultOutput(step, {
      status: "succeeded",
      retry_count: 0,
      duration_ms: 1,
      output: { access_token: "live-token-for-next-step", expires_in: 3600 },
    });

    expect(processed.scope_value).toBe(3600);
    expect(processed.raw_output).toEqual({ access_token: REDACT_MARKER, expires_in: 3600 });
  });

  test("keeps a selected secret in memory but never persists the scalar", () => {
    const step = {
      kind: "request",
      id: "signin",
      method: "POST",
      url: "https://auth.example.test/token",
      data_selector: "$.access_token",
      outputs: { access_token: { secret: true } },
    } as StepDef;

    const processed = processStepResultOutput(step, {
      status: "succeeded",
      retry_count: 0,
      duration_ms: 1,
      output: { access_token: "live-token-for-next-step" },
    });

    expect(processed.scope_value).toBe("live-token-for-next-step");
    expect(processed.result.output).toBe(REDACT_MARKER);
    expect(processed.raw_output).toEqual({ access_token: REDACT_MARKER });
  });

  test("redaction marker matches the shared isAlreadyRedacted regex", () => {
    expect(REDACT_MARKER).toMatch(/^\*\*\*redacted(?::[a-z_]+)?\*\*\*$/i);
  });

  test("step shape — RequestStep can declare outputs[].secret", () => {
    const step: StepDef = {
      kind: "request",
      id: "signin",
      method: "POST",
      url: "https://x/oauth/token",
      outputs: {
        access_token: { secret: true },
        refresh_token: { secret: true },
        expires_in: {},
      },
    } as StepDef;
    const outputs = (step as { outputs?: Record<string, { secret?: boolean }> }).outputs;
    expect(outputs?.access_token?.secret).toBe(true);
    expect(outputs?.refresh_token?.secret).toBe(true);
    expect(outputs?.expires_in?.secret).toBeUndefined();
  });

  test("scrub algorithm: only declared keys are redacted, others pass through", () => {
    const apply = (
      outputs: Record<string, { secret?: boolean }> | undefined,
      value: unknown,
    ): unknown => {
      if (!outputs) return value;
      const secretKeys = Object.entries(outputs)
        .filter(([, v]) => v?.secret === true)
        .map(([k]) => k);
      if (secretKeys.length === 0) return value;
      if (
        value === null ||
        value === undefined ||
        typeof value !== "object" ||
        Array.isArray(value)
      ) {
        return value;
      }
      const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
      for (const key of secretKeys) {
        if (key in out) out[key] = REDACT_MARKER;
      }
      return out;
    };

    const value = {
      access_token: "AKIA-real-token-here",
      refresh_token: "refresh-real",
      expires_in: 3600,
      scope: "read:all",
    };
    const scrubbed = apply(
      { access_token: { secret: true }, refresh_token: { secret: true } },
      value,
    ) as Record<string, unknown>;

    expect(scrubbed.access_token).toBe(REDACT_MARKER);
    expect(scrubbed.refresh_token).toBe(REDACT_MARKER);
    expect(scrubbed.expires_in).toBe(3600);
    expect(scrubbed.scope).toBe("read:all");
    expect(value.access_token).toBe("AKIA-real-token-here");
  });

  test("no-op when value is null / array / primitive", () => {
    const apply = (
      outputs: Record<string, { secret?: boolean }> | undefined,
      value: unknown,
    ): unknown => {
      if (!outputs) return value;
      const secretKeys = Object.entries(outputs)
        .filter(([, v]) => v?.secret === true)
        .map(([k]) => k);
      if (secretKeys.length === 0) return value;
      if (
        value === null ||
        value === undefined ||
        typeof value !== "object" ||
        Array.isArray(value)
      ) {
        return value;
      }
      const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
      for (const key of secretKeys) {
        if (key in out) out[key] = REDACT_MARKER;
      }
      return out;
    };

    const outputs = { access_token: { secret: true } };
    expect(apply(outputs, null)).toBe(null);
    expect(apply(outputs, undefined)).toBe(undefined);
    expect(apply(outputs, "raw-string-token")).toBe("raw-string-token");
    expect(apply(outputs, [{ access_token: "x" }])).toEqual([{ access_token: "x" }]);
  });
});
