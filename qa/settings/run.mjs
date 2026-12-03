import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { createSpecResults } from "../spec-results.mjs";

const base = process.env.QA_BASE;
const operatorKey = process.env.SUBKIT_API_KEY;
const evidenceDir = process.env.QA_RUNTIME + "/evidence/settings";
mkdirSync(evidenceDir, { recursive: true });
const report = createSpecResults({ file: evidenceDir + "/spec-results.json", release: process.env.QA_RELEASE_TAG });
const evidence = [];
let original;
let changed;
let changeAttempted = false;

async function request(path, { key = operatorKey, method = "GET", body, timeout = 30_000 } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(key ? { Authorization: "Bearer " + key } : {}), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}
async function observeValue(expected) {
  // A saved revision can precede the engine coordinator's next refresh.
  const started = performance.now();
  const deadline = started + 10_000;
  let first;
  let observed;
  do {
    observed = await request("/v1/settings/log.level", { timeout: 2000 });
    const sample = { status: observed.status, value: observed.body?.value, code: observed.body?.code ?? null };
    first ??= sample;
    if (sample.status !== 200 || sample.value === expected || performance.now() >= deadline) {
      return { ...sample, first, elapsed_ms: Math.round(performance.now() - started) };
    }
    await sleep(250);
  } while (true);
}

function writeEvidence() {
  writeFileSync(evidenceDir + "/settings.json", JSON.stringify({ original, changed, evidence }, null, 2) + "\n", { mode: 0o600 });
}
async function memberKey() {
  const user = await request("/v1/identity/users", { method: "POST", body: {
    email: "settings-member@subkit-qa.example", display_name: "Settings member", role: "member", invite: {},
  }});
  assert.equal(user.status, 201, "create authenticated member");
  const redeemed = await request("/v1/identity/invites/redeem", { key: null, method: "POST", body: { token: user.body.invite.plaintext_token } });
  assert.equal(redeemed.status, 200, "redeem member invite");
  const issued = await request("/v1/identity/api-keys", { method: "POST", body: {
    owner_kind: "user", owner_id: user.body.id, name: "Settings member QA", expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
  }});
  assert.equal(issued.status, 201, "issue member key");
  return issued.body.plaintext_key;
}

const testCase = report.startCase({ id: "settings-operator-save-observe-restore", title: "Operator changes and restores a global setting", steps: [
  { id: "member-global-write-denied", action: "Authenticated workspace member attempts global log.level change", expected: "Operator-only mutation is denied without changing the value" },
  { id: "operator-save-observe", action: "Operator saves log.level and observes the effective value", expected: "The saved value becomes effective" },
  { id: "operator-restore", action: "Operator restores log.level and reads the effective value", expected: "The original value becomes effective again" },
] });

try {
  const before = await request("/v1/settings/log.level");
  assert.equal(before.status, 200, "read original log.level");
  original = before.body.value;
  changed = original === "debug" ? "info" : "debug";
  evidence.push({ step: "read-original", status: before.status, value: original });

  const member = await memberKey();
  const denied = await request("/v1/settings/log.level", { key: member, method: "PUT", body: { value: changed } });
  evidence.push({ step: "member-write", status: denied.status, code: denied.body?.code });
  assert.ok([403].includes(denied.status), "authenticated member global write denied");
  report.completeStep(testCase, "member-global-write-denied", { actual: { http: denied.status, code: denied.body?.code }, evidence: ["settings/settings.json"] });

  changeAttempted = true;
  const saved = await request("/v1/settings/log.level", { method: "PUT", body: { value: changed } });
  evidence.push({ step: "operator-save", status: saved.status, code: saved.body?.code ?? null, value: saved.body?.value });
  assert.equal(saved.status, 200, "operator save");
  const observed = await observeValue(changed);
  evidence.push({ step: "operator-observe", ...observed });
  assert.equal(observed.status, 200, "observe saved setting");
  assert.equal(observed.value, changed, "saved effective value");
  report.completeStep(testCase, "operator-save-observe", { actual: observed, evidence: ["settings/settings.json"] });
} catch (error) {
  const open = testCase.steps.find(step => step.status === "unexecuted");
  if (open) report.completeStep(testCase, open.id, { status: "failed", actual: { error: error instanceof Error ? error.message : "unknown" }, evidence: ["settings/settings.json"] });
  process.exitCode = 1;
} finally {
  if (changeAttempted && original !== undefined) {
    const restored = await request("/v1/settings/log.level", { method: "PUT", body: { value: original } })
      .catch(() => ({ status: null, body: null }));
    evidence.push({ step: "restore", status: restored.status, code: restored.body?.code ?? null, value: restored.body?.value });
    const verified = restored.status === 200
      ? await observeValue(original).catch(() => ({ status: null }))
      : { status: null };
    evidence.push({ step: "verify-restore", ...verified });
    const restoredOriginal = verified.status === 200 && verified.value === original;
    report.completeStep(testCase, "operator-restore", {
      status: restoredOriginal ? "passed" : "failed",
      actual: verified,
      evidence: ["settings/settings.json"],
    });
    if (!restoredOriginal) process.exitCode = 1;
  }
  writeEvidence();
  if (testCase.steps.every(step => step.status === "passed") && !process.exitCode) report.finishCase(testCase, "passed");
  else { report.markRemaining(testCase, "inconclusive", "journey aborted before observation"); report.finishCase(testCase, "failed"); }
  report.write();
}
