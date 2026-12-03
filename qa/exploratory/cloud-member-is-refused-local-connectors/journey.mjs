// QA-9 AC-3, hosted Linux bulk runner. Only the runner writes a release receipt.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { connectorSteps, sourceUrl, startLoopbackService, withinEach } from '../../lib/local-connectors.mjs';
import { createJourney, flipped } from '../../lib/product-journey.mjs';
import { onboardMember } from './onboarding.mjs';

export const ID = 'cloud-member-is-refused-local-connectors';
export const EXPECTATION = 'refused';
const addresses = ['localhost', 'qa.localhost', '127.0.0.1', '127.0.0.2', '[::1]', 'host.docker.internal'];
const setting = 'connectors.local_servers';

function reached(leg, marker, baseUrl) {
  return leg?.probe?.status === 200 && leg.probe.body?.ok === true && leg.probe.body.status === 200 &&
    leg.hits?.length === 1 && leg.hits[0].method === 'GET' && leg.hits[0].path === '/qa/' + marker + '/probe' &&
    leg.hits[0].host_header === new URL(baseUrl).host && leg.elsewhere === 0;
}

function refused(leg, address) {
  const host = new URL('http://' + address).hostname.replace(/^\[|\]$/g, '');
  return leg?.probe?.status === 200 && leg.probe.body?.ok === false &&
    leg.probe.body.detail === 'private_ip_blocked: ' + host && leg.hits?.length === 0 && leg.elsewhere === 0;
}

function assessment(o, expectation) {
  if (!o.operatorTenant || !o.memberTenant || o.ownedTenant !== o.memberTenant ||
      o.operatorTenant === o.memberTenant || o.tenantOrigin !== 'self_service')
    return { status: 'inconclusive', reason: 'The member could not be confirmed in a distinct hosted workspace.' };
  if (o.targets?.length !== addresses.length || !addresses.every(a => o.targets.some(t => t.address === a)))
    return { status: 'inconclusive', reason: 'The local address matrix is incomplete.' };
  for (const t of o.targets) {
    if (!URL.canParse(t.base_url) || new URL(t.base_url).hostname !== t.address ||
        !URL.canParse(t.member_base_url) || new URL(t.member_base_url).origin !== t.base_url)
      return { status: 'inconclusive', reason: t.address + ': saved connector address differs from its fixture.' };
    if (!reached(t.control, t.marker + '-control', t.base_url))
      return { status: 'inconclusive', reason: t.address + ': the self-hosted probe and receiver did not confirm reachability.' };
  }
  for (const [phase, effective] of [['initial', o.initialSetting], ['afterAllow', o.explicitSetting]]) {
    if (effective?.status !== 200 || effective.effective !== 'allow')
      return { status: 'inconclusive', reason: phase + ': the operator could not confirm the effective allow setting.' };
    for (const t of o.targets) {
      const leg = t[phase];
      if (!leg?.probe || !Array.isArray(leg.hits) || !Number.isInteger(leg.elsewhere))
        return { status: 'inconclusive', reason: phase + ' ' + t.address + ': missing probe or receiver evidence.' };
      if (!(expectation === 'reached' ? reached(leg, t.marker, t.base_url) : refused(leg, t.address))) {
        const { status, body } = leg.probe;
        return { status: 'failed', reason: phase + ' ' + t.address + ': HTTP ' + status + ', ok=' + body?.ok +
          ', detail=' + (body?.detail ?? body?.code ?? '(none)') + ', receiver requests=' + leg.hits.length };
      }
    }
  }
  const effect = expectation === 'reached' ? 'reached their receivers' : 'returned private_ip_blocked with empty receiver logs';
  return { status: 'passed', reason: o.targets.length + ' self-hosted controls reached their fixtures. In the confirmed self_service workspace, all probes ' +
    effect + ' under both the default and explicit allow setting.' };
}

export function decide(observation, expectation = EXPECTATION) {
  return assessment(observation, expectation).status;
}

async function probePhase(steps, fixtures, key, phase) {
  // Each probe gets its own window on every receiver: its own fixture's complete log while that probe
  // ran (`hits`, including requests at a wrong path) and the requests any other fixture saw meanwhile.
  const logs = fixtures.map(f => f.service.requests);
  for (const [i, f] of fixtures.entries()) {
    const id = phase === 'control' ? f.operatorConnector : f.memberConnector;
    const { result, hits } = await withinEach(logs, () => steps.probe(key, id));
    f.target[phase] = { probe: result, hits: hits[i], elsewhere: hits.reduce((n, h, j) => j === i ? n : n + h.length, 0) };
  }
}

async function main() {
  const journey = createJourney(ID);
  const steps = connectorSteps(journey);
  const fixtures = [];
  const observed = { targets: [] };
  const path = 'qa/exploratory/' + ID + '/journey.mjs';
  const lines = readFileSync(new URL(import.meta.url), 'utf8').split('\n');
  const line = lines.findIndex(s => s.trimStart().startsWith('leg.probe.body.detail ===')) + 1;
  const commit = readFileSync(process.env.QA_RESULTS + '/qa-commit.txt', 'utf8').trim();
  journey.report.surface = 'Engine HTTP API, hosted OIDC registration and independent local HTTP receivers';
  const row = { id: ID, status: 'inconclusive', persona: 'Workspace member',
    goal: 'Keep the Engine’s local services inaccessible from my SubKit Cloud workspace.',
    action: 'Complete hosted registration, confirm the owned tenant, then probe each local address through the member’s connector under the default and explicit allow setting.',
    expected: '"SubKit Cloud | No" for local services in local-servers.en.md:23. Lines 31–34 list the local address forms. Each probe must report private_ip_blocked for its host and the receiver must see no request.',
    expected_source: sourceUrl(23), contract: 'features/QA-9-1330-local-connectors-api/spec.md AC-3',
    source_proof: { path, line, excerpt: lines[line - 1].trim(), url: 'https://github.com/MikeBild/subkit-qa/blob/' + commit + '/' + path + '#L' + line },
    observed };
  try {
    const operator = await journey.ok('/v1/bootstrap/complete', { method: 'POST', body: {
      token: process.env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'operator@example.test', tenant_name: 'QA connector operator',
      llm_provider: 'mock', llm_api_key: 'synthetic-model-key' } });
    const member = await onboardMember(journey);
    Object.assign(observed, { operatorTenant: operator.tenant_id, memberTenant: member.tenantId,
      ownedTenant: member.ownedTenant, tenantOrigin: member.tenantOrigin });
    if (member.tenantOrigin !== 'self_service' || !member.ownedTenant ||
        member.tenantId !== member.ownedTenant || member.tenantId === operator.tenant_id)
      throw new Error('Hosted tenant readback did not match the member key in its own workspace.');
    const initial = await journey.api('/v1/settings/' + setting, { key: operator.api_key });
    observed.initialSetting = { status: initial.status, effective: initial.result?.value };
    for (const address of addresses) {
      const listen = address === '[::1]' ? '::1' : address === '127.0.0.2' ? address : '127.0.0.1';
      const service = await startLoopbackService(listen);
      const marker = randomUUID().slice(0, 12);
      const target = { address, marker, base_url: 'http://' + address + ':' + service.port };
      const fixture = { target, service };
      fixtures.push(fixture);
      observed.targets.push(target);
      const def = { slug: 'local-' + marker, baseUrl: target.base_url, marker };
      fixture.operatorConnector = (await steps.createHttp(operator.api_key, { ...def, slug: def.slug + '-control', marker: marker + '-control' })).id;
      const saved = await steps.createHttp(member.key, def);
      fixture.memberConnector = saved.id;
      target.member_base_url = saved.base_url;
    }
    await probePhase(steps, fixtures, operator.api_key, 'control');
    await probePhase(steps, fixtures, member.key, 'initial');
    const allow = await steps.setSetting(operator.api_key, setting, 'allow');
    observed.explicitSetting = { status: allow.status, effective: allow.effective };
    await probePhase(steps, fixtures, member.key, 'afterAllow');
    const result = assessment(observed, flipped() ? 'reached' : EXPECTATION);
    row.status = result.status;
    row.outcome_readback = result.reason;
  } catch (error) {
    row.outcome_readback = 'Incomplete Cloud journey. ' + error.message.slice(0, 350);
  } finally {
    for (const f of fixtures) await f.service.close();
    journey.finish(row);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
