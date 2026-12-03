// QA-7 journey (recovery after a failure): the app asks for a held preparation (`hold_writes: true`),
// SubKit refuses it with 403 and code product_preparation_forbidden and starts nothing; the same request
// without hold_writes runs live. Row J7 in qa/exploratory/product-bearer-tokens/design.md;
// expected values fixed from the chapter before the run.
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { startIssuer } from '../../lib/oidc-issuer.mjs';
import { chapterUrl, createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'app-retries-live-after-held-preparation-is-refused';
export const EXPECTATION = 'recovers';
/** The fixed rows of design.md J7 in order: the held request (status, refusal code, no execution),
 * then the live retry. "`403 product_preparation_forbidden`" is the refusal code, as everywhere in
 * the chapter; the identifier only in `message` does not keep the promise. `stuck` (the flipped
 * expectation) keeps the refusal rows and expects the live retry not to succeed. */
export function rows(o, expectation = EXPECTATION) {
  const h = o.held ?? {};
  const r = o.retry ?? {};
  const held = [
    { row: 'held: HTTP status', expected: 403, actual: h.status ?? null },
    { row: 'held: code', expected: 'product_preparation_forbidden', actual: h.body?.code ?? null },
    { row: 'held: no execution', expected: false, actual: Boolean(h.executionId) }];
  const live = r.status === 200 && Boolean(r.executionId) && r.appReadStatus === 'succeeded' && r.body?.hold_writes === false;
  return expectation === 'recovers'
    ? [...held,
       { row: 'retry: HTTP status', expected: 200, actual: r.status ?? null },
       { row: 'retry: execution id', expected: true, actual: Boolean(r.executionId) },
       { row: 'retry: app read status', expected: 'succeeded', actual: r.appReadStatus ?? null },
       { row: 'retry: hold_writes', expected: false, actual: r.body?.hold_writes ?? null }]
    : [...held, { row: 'retry: runs live', expected: false, actual: live }];
}

/** The first row whose actual value differs from the expected one, or null. */
export const firstDeviation = (o, expectation = EXPECTATION) =>
  rows(o, expectation).find(r => r.actual !== r.expected) ?? null;

/** Pure verdict. `recovers`: the held request gets 403 with code product_preparation_forbidden and no
 * execution, and the live retry succeeds with `hold_writes: false`. `stuck` is the flipped expectation. */
export const decide = (o, expectation = EXPECTATION) => firstDeviation(o, expectation) ? 'failed' : 'passed';

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive',
    persona: 'Signed-in app end user (native app or portal of the app operator)',
    goal: 'The app recovers when it asked for a held preview: the preview is refused and the same request without hold_writes runs live.',
    action: 'With a verified ES256 token of the chapter\'s provider the app sends POST /v1/executions with {workflow_id, idempotency_key, async, input, hold_writes: true}, then the same request with a new idempotency key and without hold_writes; the Engine log is checked independently.',
    expected: '"The run then does not start as a held preparation, meaning a preview with writes held back. hold_writes: true answers 403 product_preparation_forbidden." "Runs of a product principal verified through oidc_bearer are always live." (What a product caller may do)',
    source_proof: { path: 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md', line: 77, url: chapterUrl(77),
      excerpt: '`hold_writes: true` answers `403 product_preparation_forbidden`.' },
    contract: 'features/QA-7-new-journeys-product-caller-limits/spec.md AC-1, AC-3; design.md row J7' };
  const issuer = await startIssuer();
  await runJourney(row, async () => {
    const { key, whoami } = await journey.owner();
    const product = 'qa-app';
    const audience = 'qa-app-audience';
    const workflow = await journey.publishProductWorkflow(key, product);
    await journey.configureProduct(key, { issuer, product, audience, workflowId: workflow.id, tenantSlug: whoami.tenant_slug });
    const token = issuer.mint({ aud: audience, idp: 'primary', claims: { tier: 'member' } });
    const started = await journey.api('/v1/executions', { key: token, method: 'POST', body: { workflow_id: workflow.id,
      idempotency_key: randomUUID(), async: false, input: { note: 'held preview' }, hold_writes: true } });
    const held = { status: started.status, body: started.result, executionId: started.result?.execution_id ?? null };
    if (held.executionId) journey.report.executions.push(held.executionId);
    const retry = await journey.runAsApp(token, workflow.id, 'live retry');
    const observed = { held, retry };
    row.observed = observed;
    row.outcome_readback = `held request HTTP ${held.status} ${JSON.stringify(held.body)}; live retry HTTP ${retry.status} ${retry.appReadStatus}, hold_writes ${retry.body?.hold_writes}.`;
    const expectation = flipped() ? 'stuck' : EXPECTATION;
    row.deviation = firstDeviation(observed, expectation);
    row.status = decide(observed, expectation);
  });
  await issuer.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
