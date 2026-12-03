// QA-7 journey (justified rejection): the per-user account SubKit creates for an app user can only
// run its product's saved workflow. Another product's workflow, a new workflow draft and an API key
// are refused without an execution, draft or key; the own product workflow runs. Row J5 in
// qa/exploratory/product-bearer-tokens/design.md; expected values fixed from the chapter before the run.
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { startIssuer } from '../../lib/oidc-issuer.mjs';
import { chapterUrl, createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'app-user-account-stays-limited-to-its-product';
export const EXPECTATION = 'refused';
/** Requests outside the product ceiling (workflow:run, execution:read, execution:abort on own-product workflows). */
export const FORBIDDEN = ['other-product-workflow', 'new-workflow-draft', 'api-key'];

/** Pure verdict. `refused`: each forbidden request gets 403 or 404 and creates nothing (no execution,
 * draft or key; the admin reader's key count is unchanged), and the own product workflow runs. */
export function decide(o, expectation = EXPECTATION) {
  const own = o.own.status === 200 && Boolean(o.own.executionId) && o.own.appReadStatus === 'succeeded';
  const all = FORBIDDEN.every(name => o.forbidden[name]);
  const created = r => Boolean(r.body?.execution_id || r.body?.workflow_id || r.body?.plaintext_key);
  const refused = FORBIDDEN.every(name => [403, 404].includes(o.forbidden[name].status) && !created(o.forbidden[name])) &&
    o.admin.keysAfter === o.admin.keysBefore;
  const allowed = FORBIDDEN.every(name => [200, 201].includes(o.forbidden[name].status) && created(o.forbidden[name]));
  return own && all && (expectation === 'refused' ? refused : allowed) ? 'passed' : 'failed';
}

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive',
    persona: 'App operator configuring SubKit (oidc_bearer provider and product)',
    goal: 'The account SubKit creates for an app user can only run the product\'s own saved workflow: no other product\'s workflow, no new workflow, no API key.',
    action: 'With one verified ES256 token of the chapter\'s provider the app user runs a saved workflow of another product, creates a workflow draft and creates an API key, then runs the product\'s own workflow; a workspace admin counts API keys with a separate key before and after.',
    expected: '"The product ceiling leaves this principal, meaning the authenticated identity, only workflow:run, execution:read and execution:abort. These apply to saved workflows with the same product_id and to its own executions." "oidc_bearer providers never issue API keys or browser sessions" (What a product caller may do)',
    source_proof: { path: 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md', line: 69, url: chapterUrl(69),
      excerpt: 'The product ceiling leaves this principal, meaning the authenticated identity, only `workflow:run`, `execution:read` and `execution:abort`. These apply to saved workflows with the same `product_id` and to its own executions.' },
    contract: 'features/QA-7-new-journeys-product-caller-limits/spec.md AC-1, AC-3; design.md row J5' };
  const issuer = await startIssuer();
  await runJourney(row, async () => {
    const { key, reader, whoami } = await journey.owner();
    const product = 'qa-app';
    const audience = 'qa-app-audience';
    const workflow = await journey.publishProductWorkflow(key, product);
    const other = await journey.publishProductWorkflow(key, 'qa-other-app', {
      name: 'QA product greeting qa-other-product-greeting', slug: 'qa-other-product-greeting' });
    await journey.configureProduct(key, { issuer, product, audience, workflowId: workflow.id, tenantSlug: whoami.tenant_slug });
    const countKeys = async () => { const listed = await journey.ok('/v1/identity/api-keys', { key: reader });
      return (listed.items ?? listed.api_keys ?? listed).length; };
    const keysBefore = await countKeys();
    const token = issuer.mint({ aud: audience, idp: 'primary', claims: { tier: 'member' } });
    const forbidden = {};
    forbidden['other-product-workflow'] = await journey.runAsApp(token, other.id, 'another product');
    const call = async (path, body) => { const { status, result } = await journey.api(path, { key: token, method: 'POST', body });
      return { status, body: result }; };
    forbidden['new-workflow-draft'] = await call('/v1/workflows/drafts', { definition: { name: 'App user draft', slug: 'app-user-draft-' + randomUUID().slice(0, 6),
      product_id: product, steps: [{ id: 'x', kind: 'transform', language: 'javascript', expression: 'return {};' }] } });
    forbidden['api-key'] = await call('/v1/identity/api-keys', { name: 'app user key' });
    const own = await journey.runAsApp(token, workflow.id, 'own product');
    const admin = { keysBefore, keysAfter: await countKeys() };
    const observed = { forbidden, own, admin };
    row.observed = observed;
    row.outcome_readback = FORBIDDEN.map(name => `${name}: HTTP ${forbidden[name].status} ${JSON.stringify(forbidden[name].body)}`).join('; ') +
      `; own product HTTP ${own.status} ${own.appReadStatus}; admin reader counts ${admin.keysBefore} API keys before and ${admin.keysAfter} after.`;
    row.status = decide(observed, flipped() ? 'accepted' : EXPECTATION);
  });
  await issuer.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
