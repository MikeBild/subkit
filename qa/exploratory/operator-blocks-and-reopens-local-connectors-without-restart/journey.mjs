import assert from 'node:assert/strict';
// QA-9 journey J2 (justified rejection and recovery, AC-2): a self-hosted operator blocks local
// addresses for all connectors with `connectors.local_servers=deny` and opens them again with `allow`,
// without restarting the engine. Under deny the local service receives nothing; after allow it is
// reached again; a separate admin reader sees both changes in the audit trail.
// Row J2 in features/QA-9-1330-local-connectors-api/design.md; expected values fixed before the run.
import { consentVerified, provenance, withFixtureConsent } from '../../lib/functional-connector-consent.mjs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { all, connectorSteps, exactGets, now, operatorEvidence, probeReached, sourceUrl, startLoopbackService, verdictOf, windowOf, within } from '../../lib/local-connectors.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'operator-blocks-and-reopens-local-connectors-without-restart';
export const evidence = results => operatorEvidence(ID, sourceUrl(114), results);
export const EXPECTATION = 'blocked_then_reopened';
export const SETTING = 'connectors.local_servers';

/** Reached: the saved probe path's GET inside the probe's own window, the call path's GET inside the
 * call's window. A receipt without these windows is inconclusive (null). */
const reached = (leg, phase, connectorId) => all(
  probeReached(leg?.probe?.status === 200 && leg.probe.body?.ok === true && leg.probe.body.status === 200,
    windowOf(leg, 'probe_hits'), hits => exactGets(hits, ['/qa/before/probe'])),
  leg?.call?.status === 200 && leg.call.body?.status === 200 &&
  leg.call.body.body?.service === '127.0.0.1' && leg.call.body.metadata?.connector_id === connectorId &&
  leg.call.body.metadata?.path === `/qa/${phase}/call`,
  windowOf(leg, 'call_hits') && exactGets(leg.call_hits, [`/qa/${phase}/call`]) && exactGets(leg.hits, ['/qa/before/probe', `/qa/${phase}/call`]));
const refused = leg => leg?.probe?.status === 200 && leg.probe.body?.ok === false &&
  leg.probe.body.detail === 'private_ip_blocked: localhost' && leg.call?.status === 422 &&
  leg.call.body?.code === 'unprocessable_entity' && leg.call.body.message === 'private_ip_blocked: localhost' &&
  exactGets(leg.hits, []);
/** The audit entry of one setting change: written by the operator, successful, inside the window of
 * that change's PUT. The cited chapters promise an entry per change, not its values in the entry. */
const records = (entry, change, actor) => typeof actor === 'string' && entry.actor_id === actor && entry.result === 'success' &&
  change?.requested_at <= entry.ts && entry.ts <= change.answered_at;

/** Pure verdict. `blocked_then_reopened`: reached before; `deny` is effective at once and refuses
 * probe and call with nothing at the service; `allow` is effective at once and the service is reached
 * again (each probe and call counted only inside its own window; without windows: inconclusive); the reader's audit trail has exactly two `settings.changed` entries for the setting in the
 * run window, by the operator, one inside the window of each PUT (deny first, then allow). `ignored`: the service is still reached
 * while `deny` is effective. */
export function decide(o, expectation = EXPECTATION) {
  const changes = o.audit?.status === 200 ? o.audit.items : [];
  const audited = Array.isArray(changes) && changes.length === 2 && changes.every(e => e?.action === 'settings.changed' && e.resource_id === SETTING) &&
    records(changes[0], o.deny, o.operator_id) && records(changes[1], o.allow, o.operator_id);
  // Source proof for the run receipt.
  if (expectation !== 'blocked_then_reopened') return verdictOf(o.deny?.effective === 'deny', reached(o.denied, 'denied', o.connector_id));
  return verdictOf(consentVerified(o.consent), o.service_log === 4, reached(o.before, 'before', o.connector_id), o.deny?.status === 200 && o.deny.effective === 'deny',
    refused(o.denied), o.allow?.status === 200 && o.allow.effective === 'allow', reached(o.reopened, 'reopened', o.connector_id), audited);
}

async function main() {
  const journey = createJourney(ID);
  journey.report.provenance = provenance();
  journey.report.surface = 'Engine HTTP API with the operator\'s API key; loopback fixture service; audit trail read with a separate admin key';
  const row = { id: ID, status: 'inconclusive',
    ...evidence(),
    goal: 'Shut all connectors off from local services at once, and open them again, without restarting the engine, with both changes on record.',
    action: 'Assert initial Egress consent request and zero delivery; explicitly authorize fixture-scoped operations through the synthetic operator session, then clean up only test-owned state. Connect a local HTTP service (http://localhost:<port>) and reach it; PUT /v1/settings/connectors.local_servers {"value":"deny"}; probe and call; PUT ... {"value":"allow"}; probe and call; a separate workspace admin reads GET /v1/audit-log?action=settings.changed&resource_id=connectors.local_servers.',
    expected: '"connectors.local_servers | allow, deny | allow | Allows or blocks local addresses for all connectors. Takes effect immediately, without a restart." Troubleshooting: "Local address blocked on a self-hosted engine | connectors.local_servers is set to deny. | Set it to allow."',
    contract: 'features/QA-9-1330-local-connectors-api/spec.md AC-2; design.md row J2' };
  let service;
  await runJourney(row, async () => {
    service = await startLoopbackService('127.0.0.1');
    const { key, reader, ownerId } = await journey.owner();
    const steps = connectorSteps(journey);
    const initialSetting = (await journey.ok(`/v1/settings/${SETTING}`, { key })).value;
    assert.ok(['allow', 'deny'].includes(initialSetting));
    const at = now();
    const slug = 'qa-local-' + randomUUID().slice(0, 12);
    const connector = await steps.createHttp(key, { slug, baseUrl: `http://localhost:${service.port}`, marker: 'before' });
    const leg = async marker => {
      // The probe path is the connector's saved probe_endpoint (`/qa/before/probe`). Each operation gets
      // its own complete window; `hits` is the whole leg.
      const probe = await within(service.requests, () => steps.probe(key, connector.id));
      const call = await within(service.requests, () => steps.call(key, connector.id, marker));
      return { probe: probe.result, probe_hits: probe.hits, call: { status: call.result.status, body: call.result.body }, call_hits: call.hits,
        hits: [...probe.hits, ...call.hits] };
    };
    let settingNeedsRestore = false;
    try {
      const deniedConsent = await within(service.requests, () => steps.call(key, connector.id, 'before'));
      const grants = ['before', 'denied', 'reopened'].map(marker => ({
        class: 'egress', area: 'http', connector_id: connector.id,
        operation: `GET http://localhost:${service.port}/qa/${marker}/call`, mode: 'allow',
      }));
      await withFixtureConsent(journey, deniedConsent, grants, async consent => {
        const before = await leg('before');
        settingNeedsRestore = true;
        const deny = await steps.setSetting(key, SETTING, 'deny');
        const denied = await leg('denied');
        const allow = await steps.setSetting(key, SETTING, 'allow');
        if (allow.status === 200 && allow.effective === initialSetting) settingNeedsRestore = false;
        const reopened = await leg('reopened');
        const audit = await steps.audit(reader, { action: 'settings.changed', resourceId: SETTING, since: at });
        const observed = { at, consent, operator_id: ownerId, connector_id: connector.id, before, deny, denied, allow, reopened, audit,
          service_log: service.requests.length };
        row.observed = observed;
        const describe = l => `probe ok=${l.probe.body?.ok}${l.probe.body?.detail ? ` (${l.probe.body.detail})` : ''}, call HTTP ${l.call.status} ${l.call.body?.code ?? 'upstream ' + l.call.body?.status}, service received ${l.hits.length}`;
        row.outcome_readback = `before: ${describe(before)}. deny: PUT HTTP ${deny.status}, effective ${deny.effective}; ${describe(denied)}. ` +
          `allow: PUT HTTP ${allow.status}, effective ${allow.effective}; ${describe(reopened)}. ` +
          `Reader audit HTTP ${audit.status}: ${audit.items.map(e => e.action + ' ' + e.resource_id + ' at ' + e.ts + ' ' + e.result).join('; ') || 'no entries'}.`;
      });
      row.status = decide(row.observed, flipped() ? 'ignored' : EXPECTATION);
    } finally {
      // Restore the captured effective value, including after a failed leg.
      if (settingNeedsRestore) {
        const restored = await steps.setSetting(key, SETTING, initialSetting);
        assert.equal(restored.status, 200);
        assert.equal(restored.effective, initialSetting);
      }
      await journey.ok(`/v1/connectors/${connector.id}`, { key, method: 'DELETE' }, [200, 204]);
    }
  });
  await service?.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
