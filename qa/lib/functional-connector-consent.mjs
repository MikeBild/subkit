// Consent setup for the two ordinary local connector functional journeys (#1447).
// Policy reference: when-subkit-asks.en.md, Full connector responses to external clients.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { all, windowOf } from './local-connectors.mjs';

export const consentVerified = c => c == null ? null : all(
  c.denied?.status === 409 && c.denied.body?.code === 'approval_required' &&
    c.denied.body?.details?.reason?.class === 'egress',
  windowOf(c, 'denied_hits') === null ? null : c.denied_hits.length === 0,
  c.authorization?.status === 200,
  c.cleanup?.status === 200,
);

export function provenance() {
  return {
    driver_revision: readFileSync(process.env.QA_RESULTS + '/qa-commit.txt', 'utf8').trim(),
    release: JSON.parse(readFileSync(process.env.QA_RESULTS + '/release.json', 'utf8')),
  };
}

/** The synthetic operator permits only the explicitly named fixture operations. Never adopt or
 * replace other rules; read the current revision again when removing exactly our additions. */
export async function withFixtureConsent(journey, denied, grants, run) {
  const consent = { denied: denied.result, denied_hits: denied.hits, scopes: grants };
  assert.equal(consent.denied.status, 409, 'initial consent request');
  assert.equal(consent.denied.body?.code, 'approval_required');
  assert.equal(consent.denied.body?.details?.reason?.class, 'egress');
  assert.deepEqual(consent.denied_hits, [], 'no delivery before consent');
  const path = journey.prefix() + '/v1/workspace/approval-rules';
  const before = await journey.ok(path, { session: true });
  const matches = (rule, grant) => Object.entries(grant).every(([key, value]) => rule[key] === value);
  assert.ok(grants.every(g => !before.rules.some(r => matches(r, g))), 'grants belong to new fixtures');
  try {
    const authorization = await journey.api(path, { session: true, method: 'PUT', body: {
      expected_tenant_id: before.tenant_id, revision: before.revision, adopt: [], rules: [...before.rules, ...grants],
    } });
    consent.authorization = { status: authorization.status };
    assert.equal(authorization.status, 200, 'operator consent');
    await run(consent);
  } finally {
    const current = await journey.ok(path, { session: true });
    const remaining = current.rules.filter(rule => !grants.some(g => matches(rule, g)));
    const cleanup = await journey.api(path, { session: true, method: 'PUT', body: {
      expected_tenant_id: before.tenant_id, revision: current.revision, adopt: [], rules: remaining,
    } });
    consent.cleanup = { status: cleanup.status };
    assert.equal(cleanup.status, 200, 'remove only fixture grants');
    const restored = await journey.ok(path, { session: true });
    assert.deepEqual(restored.rules, remaining, 'unrelated rules preserved on readback');
  }
  return consent;
}
