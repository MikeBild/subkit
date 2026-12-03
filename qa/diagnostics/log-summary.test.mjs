import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "./log-summary.mjs";
test("log summaries retain counts and omit raw messages", () => {
  const result = analyze(
    [
      '{"event":"engine.start","level":"warn","message":"secret"}',
      "fatal exception",
      "",
    ],
    "desktop",
  );
  assert.equal(result.lines, 2);
  assert.equal(result.errors, 1);
  assert.equal(result.warnings, 1);
  assert.deepEqual(result.events, { "engine.start": 1 });
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});
import { inspectRuntime } from "./runtime.mjs";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("desktop and CLI diagnostics group failures within the time window", () => {
  const dir = mkdtempSync(join(tmpdir(), "subkit-qa-log-test-")),
    file = join(dir, "events");
  try {
    const at = "2026-11-23T12:00:00Z";
    writeFileSync(
      file,
      [
        at + " WARN runner.exit [private details]",
        JSON.stringify({
          ts: at,
          kind: "http.response",
          status: 503,
          url: "secret-url",
        }),
        JSON.stringify({
          ts: "2026-11-22T12:00:00Z",
          kind: "http.response",
          status: 500,
        }),
      ].join("\n"),
    );
    const v = inspectRuntime(file, Date.parse(at) - 1, Date.parse(at) + 1);
    assert.equal(v.records, 2);
    assert.equal(v.errors, 1);
    assert.equal(v.warnings, 1);
    assert.deepEqual(v.http, { "503": 1 });
    assert.doesNotMatch(JSON.stringify(v), /private details|secret-url/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
