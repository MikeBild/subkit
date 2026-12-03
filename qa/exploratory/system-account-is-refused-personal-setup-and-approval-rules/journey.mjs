// QA-15 journey (justified rejection): an integration running as a system account can neither read
// nor change setup choices or approval rules (403 person_required), while the person keeps and
// changes theirs. Row J2 in qa/exploratory/reference-desktop-rules-schedules/design.md; expected
// values fixed before the run.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { docChapter, firstDeviation as first, itemsOf, loopbackModel, systemAccount, useLoopbackModel } from '../../lib/doc-journey.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'system-account-is-refused-personal-setup-and-approval-rules';
export const EXPECTATION = 'refused';
export const CALLS = ['GET setup', 'PUT setup', 'GET approval-rules', 'POST dismiss', 'DELETE rule'];
const doc = docChapter('reference-desktop-rules-schedules', 'routes');

/** The fixed rows of design.md J2 in order. `refused`: every system-account call gets 403
 * person_required; the person's own PUT stores `first_job`, the browser session reads exactly that
 * value back (never the system account's marker), and the audit log holds exactly one
 * `user.setup_updated`, by the person. The approval-rule writes target a real rule of the person: the
 * chat offered it, it is still the same offered rule after the system account's dismiss, the person
 * then stores it in the browser, and it is still the same active, unrevoked rule after the system
 * account's DELETE (each read by the person's own key). */
export function rows(o, expectation = EXPECTATION) {
  const system = CALLS.flatMap(call => {
    const r = o.system?.[call] ?? {};
    return expectation === 'refused'
      ? [{ row: `system ${call}: HTTP status`, expected: 403, actual: r.status ?? null },
         { row: `system ${call}: code`, expected: 'person_required', actual: r.body?.code ?? null }]
      : [{ row: `system ${call}: HTTP status`, expected: [200, 204].includes(r.status) ? r.status : 200, actual: r.status ?? null }];
  });
  const p = o.person ?? {};
  const r = p.rule ?? {};
  const same = (a, b) => Boolean(a?.id) && JSON.stringify(a) === JSON.stringify(b);
  return [...system,
    { row: 'person PUT setup: HTTP status', expected: 200, actual: p.put?.status ?? null },
    { row: 'person PUT setup: first_job', expected: p.marker ?? null, actual: p.put?.body?.first_job ?? null },
    { row: 'person GET approval-rules: HTTP status', expected: 200, actual: p.rules?.status ?? null },
    { row: 'browser readback: first_job', expected: p.marker ?? null, actual: o.browser?.body?.first_job ?? null },
    expectation === 'refused'
      ? { row: 'audit user.setup_updated: actors', expected: [o.personId ?? null], actual: (o.audit ?? []).map(entry => entry.actor_id) }
      : { row: 'audit user.setup_updated: entries', expected: 2, actual: (o.audit ?? []).length },
    { row: 'rule offered by the chat', expected: ['offered', null, null], actual: [r.offered?.state ?? null, r.offered?.decided_at ?? null, r.offered?.revoked_at ?? null] },
    expectation === 'refused'
      ? { row: 'rule after system dismiss: unchanged', expected: true, actual: same(r.afterDismiss, r.offered) }
      : { row: 'rule after system dismiss: dismissed', expected: 'dismissed', actual: r.afterDismiss?.state ?? null },
    { row: 'person stores the rule in the browser', expected: 'active', actual: r.accepted?.state ?? null },
    expectation === 'refused'
      ? { row: 'rule after system DELETE: unchanged', expected: [true, 'active', null],
          actual: [same(r.afterDelete, r.accepted), r.afterDelete?.state ?? null, r.afterDelete?.revoked_at ?? null] }
      : { row: 'rule after system DELETE: revoked', expected: 'revoked', actual: r.afterDelete?.state ?? null }];
}

/** The first row whose actual value differs from the expected one, or null. */
export const firstDeviation = (o, expectation = EXPECTATION) => first(rows(o, expectation));
/** Pure verdict over the fixed rows. */
export const decide = (o, expectation = EXPECTATION) => firstDeviation(o, expectation) ? 'failed' : 'passed';

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API (system account key, person API key, Cockpit browser session)';
  const row = { id: ID, status: 'inconclusive',
    persona: 'Workspace administrator',
    goal: 'An integration running as a system account can neither read nor change anyone\'s setup choices or approval rules, while the person keeps theirs.',
    action: 'With a system account\'s key: GET and PUT /v1/identity/me/setup (first_job marker), GET /v1/approval-rules, POST /v1/approval-rules/{id}/dismiss and DELETE /v1/approval-rules/{id} on a real rule of the person (offered in a chat by a loopback model, stored by the person in the browser between the two), each followed by the person\'s read of that rule; the person\'s API key stores first_job and lists approval rules; the person\'s browser session reads the setup back; a separate admin key reads user.setup_updated from the audit log; the Engine log is checked independently.',
    expected: '"“A person” means a user account, not a system account. A system account gets 403 person_required." (Routes); GET/PUT /v1/identity/me/setup, GET /v1/approval-rules, dismiss and DELETE are "A person"; "user.setup_updated | A person changed their setup choices." (Audit actions)',
    ...doc.cite(36, '“A person” means a user account, not a system account. A system account gets `403 person_required`.'),
    contract: 'features/QA-15-docs-reference-desktop-rules-schedules/spec.md AC-1, AC-3; design.md row J2', model_requests: [] };
  await runJourney(row, async () => {
    const { key, reader, ownerId, whoami } = await journey.owner();
    const system = await systemAccount(journey, key, 'QA setup integration');
    const systemMarker = 'System account first job ' + randomUUID().slice(0, 8);
    // The person states a standing rule in a chat; the loopback model offers it (propose_approval_rule).
    const slug = 'qa-rules-' + randomUUID().slice(0, 8);
    const words = `From now on always save the connector draft ${slug} without asking.`;
    const model = await loopbackModel([['propose_approval_rule', { quote: words, tool: 'save_connector_draft', args: { slug } }]], slug, row.model_requests);
    const view = rule => rule && { id: rule.id, state: rule.state, tool: rule.tool, target: rule.target ?? null,
      decided_at: rule.decided_at ?? null, revoked_at: rule.revoked_at ?? null };
    const ruleOf = async () => view(itemsOf((await journey.ok('/v1/approval-rules', { key })))
      .find(rule => rule.target === slug || JSON.stringify(rule).includes(slug)));
    try {
      await useLoopbackModel(journey, key, whoami.tenant_id, model);
      const chat = await journey.ok('/v1/conversations', { key, method: 'POST', body: { title: slug } }, [201]);
      await journey.ok('/v1/conversations/' + chat.conversation.id + '/messages', { key, method: 'POST', body: { message: words } });
    } finally { await model.close(); }
    const offered = await ruleOf();
    const target = offered?.id ?? randomUUID();
    const requests = {
      'GET setup': ['/v1/identity/me/setup', {}],
      'PUT setup': ['/v1/identity/me/setup', { method: 'PUT', body: { first_job: systemMarker } }],
      'GET approval-rules': ['/v1/approval-rules', {}],
      'POST dismiss': [`/v1/approval-rules/${target}/dismiss`, { method: 'POST', body: {} }],
      'DELETE rule': [`/v1/approval-rules/${target}`, { method: 'DELETE' }],
    };
    const refused = {};
    const ask = async call => {
      const [path, options] = requests[call];
      const { status, result } = await journey.api(path, { key: system.key, ...options });
      refused[call] = { status, body: result };
    };
    for (const call of ['GET setup', 'PUT setup', 'GET approval-rules', 'POST dismiss']) await ask(call);
    const afterDismiss = await ruleOf();
    const stored = await journey.api(journey.prefix() + `/v1/approval-rules/${target}/accept`, { session: true, method: 'POST', body: {} });
    const accepted = await ruleOf();
    await ask('DELETE rule');
    const afterDelete = await ruleOf();
    const marker = 'Sort the invoices of the week ' + randomUUID().slice(0, 8);
    const put = await journey.api('/v1/identity/me/setup', { key, method: 'PUT', body: { first_job: marker } });
    const rules = await journey.api('/v1/approval-rules', { key });
    const browser = await journey.api(journey.prefix() + '/v1/identity/me/setup', { session: true });
    const audit = itemsOf(await journey.ok('/v1/audit-log?action=user.setup_updated&limit=100', { key: reader }))
      .filter(entry => entry.action === 'user.setup_updated')
      .map(entry => ({ action: entry.action, actor_id: entry.actor_id ?? entry.actor?.id ?? null, actor_type: entry.actor_type ?? entry.actor?.type ?? null }));
    const observed = { personId: ownerId, systemId: system.id, systemMarker, system: refused,
      person: { marker, put: { status: put.status, body: put.result && { first_job: put.result.first_job } },
        rules: { status: rules.status, body: rules.result && { items: itemsOf(rules.result).map(view) } },
        rule: { offered, afterDismiss, accept: { status: stored.status, code: stored.result?.code ?? null }, accepted, afterDelete } },
      browser: { status: browser.status, body: browser.result && { first_job: browser.result.first_job } }, audit };
    row.observed = observed;
    row.outcome_readback = CALLS.map(c => `system ${c}: HTTP ${refused[c].status} ${refused[c].body?.code ?? ''}`).join('; ') +
      `; person PUT HTTP ${put.status}; browser readback first_job ${JSON.stringify(browser.result?.first_job)}; ` +
      `admin reader audit: ${audit.length} user.setup_updated (${audit.map(a => a.actor_id === ownerId ? 'person' : a.actor_id).join(', ')}); ` +
      `approval rule ${offered?.id ?? 'absent'}: offered ${offered?.state}, after system dismiss ${afterDismiss?.state}, ` +
      `person stores it in the browser HTTP ${stored.status} (${accepted?.state}), after system DELETE ${afterDelete?.state}.`;
    const expectation = flipped() ? 'accepted' : EXPECTATION;
    row.deviation = firstDeviation(observed, expectation);
    row.status = decide(observed, expectation);
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
