import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? "playwright");
const base = new URL(process.env.QA_BASE);
const out = `${process.env.QA_RUNTIME}/evidence`;
const release = JSON.parse(process.env.QA_RELEASE);
assert.equal(release.tag, process.env.QA_RELEASE_TAG);
const report = { release: release.tag, product_commit: release.product_commit, cases: [] };
mkdirSync(out, { recursive: true });
const save = () => writeFileSync(`${out}/approval-lifecycle.json`, JSON.stringify(report, null, 2) + "\n");
async function api(path, key, { method = "GET", body, want = 200 } = {}) {
  const response = await fetch(new URL(path, base), {
    method, headers: { "content-type": "application/json", ...(key && { authorization: `Bearer ${key}` }) },
    body: body && JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  assert.equal(response.status, want, `${method} ${path} ${data?.code ?? ""}`);
  return data;
}
function goal(id, expected, actual, ok) {
  report.cases.push({ id, expected, actual, status: ok ? "passed" : "failed" });
  save();
}
function authority(row) {
  return {
    id: row.id, version: row.workflow_version_id, environment: row.execution_environment,
    digest: row.effect_manifest_digest, actor: row.created_by,
  };
}
const definition = value => ({
  name: "QA approval lifecycle", slug: "qa-approval-lifecycle",
  steps: [{ id: "result", kind: "transform", expression: `return {result_markdown:'${value}'};` }],
});
let browser;
let stage = "bootstrap";
try {
  const boot = await api("/v1/bootstrap/complete", null, { method: "POST", body: {
    token: process.env.SUBKIT_BOOTSTRAP_KEY, admin_email: "qa-approval@example.test",
    tenant_name: "QA Approval", llm_provider: "mock", llm_api_key: "mock",
  } });
  stage = "signed-in browser session";
  const ownerKey = (await api("/v1/identity/api-keys", boot.api_key, { method: "POST", want: 201, body: {
    owner_kind: "user", owner_id: boot.user_id, name: "QA disposable browser owner",
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  } })).plaintext_key;
  assert.ok(ownerKey, "user-owned browser credential issued");
  browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? "/usr/bin/chromium" });
  const page = await browser.newPage();
  await page.goto(base.href);
  await page.getByTestId("auth-provider-api-key").click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(ownerKey);
  const [login] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === "/v1/identity/login/start" &&
      response.request().method() === "POST"),
    field.locator("xpath=ancestor::form").locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(), 302, "user-owned browser session accepted");
  await page.waitForURL(/\/cockpit/);
  const csrf = await page.evaluate(async () => (await (await fetch("/v1/cockpit/bootstrap")).json()).csrf_token);
  assert.ok(csrf, "authenticated Cockpit CSRF receipt");
  stage = "dev grant and independent read";
  const draft = await api("/v1/workflows/drafts", boot.api_key, { method: "POST", want: 201, body: { definition: definition("approval-v1") } });
  const workflow = `/v1/workflows/${draft.workflow_id}`;
  const endpoint = `${workflow}/execution-authorities`;
  const preview = (version, env) => api(`${workflow}/versions/${version}/authority-preview?environment=${env}`, boot.api_key);
  const approve = (version, env, reviewed, digest = reviewed.digest) => page.evaluate(async ({ endpoint, csrf, body }) => {
    const response = await fetch(endpoint, { method: "POST",
      headers: { "content-type": "application/json", "x-subkit-csrf": csrf }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => null);
    return { status: response.status, id: data?.id ?? null, code: data?.code ?? null };
  }, { endpoint, csrf, body: {
    workflow_version_id: version, expected_manifest_digest: digest, execution_environment: env,
    ...reviewed.suggested_bounds,
  } });
  const devPreview = await preview(draft.version_id, "dev");
  const dev = await approve(draft.version_id, "dev", devPreview);
  const read = async grant => grant.id ? authority(await api(`${endpoint}/${grant.id}`, boot.api_key)) : null;
  const devRead = await read(dev);
  goal("approval-dev-authority-records-version-and-environment",
    "An authorized browser grants a dev authority that an independent API client reads back for the exact reviewed version.",
    { grant: dev, observed: devRead }, dev.status === 201 && devRead?.version === draft.version_id &&
      devRead.environment === "dev" && devRead.digest === devPreview.digest);

  stage = "changed draft and stale review";
  const updated = await api(`${workflow}/draft`, boot.api_key, { method: "PUT", body: {
    definition: definition("approval-v2"), expected_draft_version_id: draft.version_id,
  } });
  const secondDev = await preview(updated.version_id, "dev");
  const stale = await approve(updated.version_id, "dev", secondDev, devPreview.digest);
  const devAfter = await read(dev);
  goal("approval-version-change-requires-fresh-review",
    "Submitting the earlier review for the changed draft is rejected. The existing authority still points to the reviewed first version.",
    { changed_version: updated.version_id, old_authority: devAfter, stale_attempt: stale, digest_changed: secondDev.digest !== devPreview.digest },
    updated.version_id !== draft.version_id && stale.status === 409 && stale.code === "authority_manifest_changed" &&
      devAfter?.version === draft.version_id && secondDev.digest !== devPreview.digest);

  stage = "prod grant and independent read";
  const prodPreview = await preview(draft.version_id, "prod");
  const prod = await approve(draft.version_id, "prod", prodPreview);
  const prodRead = await read(prod);
  goal("approval-prod-is-distinct-from-dev",
    "Separate approval for the same version creates a production authority without changing the dev authority.",
    { grant: prod, dev: devAfter, prod: prodRead }, prod.status === 201 && prodRead?.id !== devRead?.id &&
      prodRead?.environment === "prod" && prodRead?.version === draft.version_id &&
      prodRead.digest === prodPreview.digest && devAfter?.environment === "dev");

  stage = "independent audit read";
  const records = (await api("/v1/audit-log?action=workflow.authority_granted&limit=50", boot.api_key)).items;
  const expected = [devRead, prodRead].filter(Boolean);
  const entries = records.filter(row => expected.some(item => item.id === row.resource_id)).map(row => ({
    action: row.action, result: row.result, authority: row.resource_id, actor: row.actor_id,
    version: row.details.workflow_version_id, environment: row.details.execution_environment,
  }));
  goal("approval-audit-binds-authority-to-reviewed-record",
    "The separate audit API returns one successful grant per authority with the same actor, version and environment.",
    { entries }, expected.length === 2 && entries.length === 2 && expected.every(item =>
      entries.filter(row => row.authority === item.id && row.actor === item.actor && row.version === item.version &&
        row.environment === item.environment && row.result === "success" && row.action === "workflow.authority_granted").length === 1));
} catch (error) {
  report.harness = { stage, error: error.message.split("\n")[0].replace(/https?:\/\/[^ ]+/g, "<origin>").slice(0, 200) };
  process.exitCode = 1;
} finally {
  await browser?.close();
  save();
}
if (report.cases.length !== 4 || report.cases.some(item => item.status !== "passed")) process.exitCode = 1;
