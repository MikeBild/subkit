import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

const base = process.env.QA_BASE;
const runtime = process.env.QA_RUNTIME;
const auth = { 'Content-Type': 'application/json' };

async function call(path, expected, body, headers = auth) {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  assert.equal(response.status, expected, path);
  return response.json();
}

const boot = await call('/v1/bootstrap/complete', 200, {
  token: process.env.SUBKIT_BOOTSTRAP_KEY,
  admin_email: 'golden-reviewer@subkit-qa.example',
  tenant_name: 'Cockpit Golden Journey',
  llm_provider: 'mock',
  llm_api_key: 'mock',
});
const admin = boot.api_key;
const bearer = { Authorization: 'Bearer ' + admin, 'Content-Type': 'application/json' };
const key = await call('/v1/identity/api-keys', 201, {
  owner_kind: 'user',
  owner_id: boot.user_id,
  name: 'Cockpit golden reviewer',
  expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
}, bearer);
const connector = await call('/v1/connectors', 201, {
  name: 'Golden HTTP connector',
  slug: 'golden-http',
  driver: 'http',
  base_url: 'http://qa-fixture.invalid',
  environment: 'dev',
  auth_type: 'none',
}, bearer);
const workflow = await call('/v1/workflows', 201, {
  name: 'Golden review workflow',
  slug: 'golden-review-workflow',
  input_schema: { type: 'object' },
  steps: [{
    id: 'review-only',
    kind: 'request',
    connector_id: connector.id,
    method: 'GET',
    path: '/health',
  }],
}, bearer);
writeFileSync(runtime + '/cockpit-golden.json', JSON.stringify({
  workflowId: workflow.id,
  workflowName: 'Golden review workflow',
  browserKey: key.plaintext_key,
}, null, 2), { mode: 0o600 });
console.log('Synthetic Cockpit golden fixture provisioned');
