// QA-5 journey (success): a signed-in app user runs the product's saved workflow with the app's
// own ES256 token; SubKit creates a member product user for the subject. Row in
// qa/exploratory/product-bearer-tokens/design.md; expected values fixed from the chapter before the run.
import { pathToFileURL } from 'node:url';
import { startIssuer } from '../../lib/oidc-issuer.mjs';
import { chapterUrl, createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'app-user-runs-product-workflow-with-own-sign-in';
export const EXPECTATION = 'accepted';

/** Pure verdict over the observations. `accepted`: the run succeeds with the workflow's output, the
 * app reads it back, and the admin reader sees exactly one new product user with the member role.
 * qa/lib/verify-log.py then requires that execution, and no other, in the Engine log. */
export function decide(o, expectation = EXPECTATION) {
  const accepted = o.run.status === 200 && Boolean(o.run.executionId) && o.run.appReadStatus === 'succeeded' &&
    String(o.run.body?.output?.result_markdown).startsWith(o.marker) &&
    o.admin.productUsers.length === 1 && o.admin.productUsers[0].role === 'member';
  const refused = o.run.status === 401 && !o.run.executionId && o.admin.productUsers.length === 0;
  return (expectation === 'accepted' ? accepted : refused) ? 'passed' : 'failed';
}

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive',
    persona: 'Signed-in app end user (native app or portal of the app operator)',
    goal: 'Start the app\'s assistant workflow with the app\'s own sign-in, without a SubKit key.',
    action: 'The app sends POST /v1/executions with only {workflow_id, idempotency_key, async, input} and Authorization: Bearer <ES256 access token> from the app\'s issuer; a workspace admin then reads executions and users with a separate API key.',
    expected: '"SubKit claims a token only when it is a compact JWS ... and its iss equals a configured issuer_url." "On a subject\'s first verified token, SubKit creates a product user. It gets the built-in member role" "POST /v1/executions with a workflow_id and no source runs that saved workflow."',
    source_proof: { path: 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md', line: 69, url: chapterUrl(69),
      excerpt: 'On a subject\'s first verified token, SubKit creates a product user. It gets the built-in member role' },
    contract: 'features/QA-5-new-journeys-product-bearer-tokens/spec.md AC-1, AC-3; design.md row J1' };
  const issuer = await startIssuer();
  await runJourney(row, async () => {
    const { key, reader, ownerId, readerId, whoami } = await journey.owner();
    const product = 'qa-app';
    const workflow = await journey.publishProductWorkflow(key, product);
    await journey.configureProduct(key, { issuer, product, audience: 'qa-app-audience', workflowId: workflow.id,
      tenantSlug: whoami.tenant_slug });
    const token = issuer.mint({ aud: 'qa-app-audience', idp: 'primary', claims: { tier: 'member' } });
    const run = await journey.runAsApp(token, workflow.id, 'hello from the app');
    const admin = await journey.adminView(reader, [ownerId, readerId]);
    const observed = { run, admin, marker: workflow.marker, issuer_requests: issuer.requests.length };
    row.observed = observed;
    row.outcome_readback = `App call HTTP ${run.status}, app readback ${run.appReadStatus}; output ${JSON.stringify(run.body?.output ?? null)}; admin reader sees ${admin.productUsers.length} new product user(s) ${JSON.stringify(admin.productUsers.map(u => u.role))}.`;
    row.status = decide(observed, flipped() ? 'refused' : EXPECTATION);
  });
  await issuer.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
