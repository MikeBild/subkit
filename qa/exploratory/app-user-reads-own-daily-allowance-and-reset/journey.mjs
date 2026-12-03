// QA-8 journey (success): the signed-in app user reads today's allowance with the app's own token,
// asks once, and reads it again; a second user of the same app still has the full allowance.
// Row J7 in qa/exploratory/product-bearer-tokens/design.md; expected values fixed before the run.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { startIssuer } from '../../lib/oidc-issuer.mjs';
import { chapterUrl, createJourney, DAILY_QUOTA, flipped, isBudget, now, quotaWorkflow, runJourney, usageOf } from '../../lib/product-journey.mjs';

export const ID = 'app-user-reads-own-daily-allowance-and-reset';
export const EXPECTATION = 'counted';

/** Pure verdict. `counted`: before the run the user's budget is 0 of 1 for today's Berlin day with
 * resetsAt at the next Berlin midnight, the run succeeds with `usage {usedToday: 1, dailyLimit: 1}`,
 * afterwards the user's budget reads 1 of 1 and the second user's 0 of 1. */
export function decide(o, expectation = EXPECTATION) {
  const ran = o.run.status === 200 && Boolean(o.run.executionId) && o.run.appReadStatus === 'succeeded';
  const usage = usageOf(o.result);
  const counted = ran && isBudget(o.before, 0, o.at) && usage?.usedToday === 1 && usage?.dailyLimit === DAILY_QUOTA.limit &&
    isBudget(o.after, 1, o.at) && isBudget(o.other, 0, o.at);
  const notCounted = ran && isBudget(o.after, 0, o.at);
  return (expectation === 'counted' ? counted : notCounted) ? 'passed' : 'failed';
}

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive',
    persona: 'Signed-in app end user (native app or portal of the app operator)',
    goal: 'See in the app how much of today\'s allowance is left and when it renews, before and after asking the assistant.',
    action: 'The app reads GET /v1/budget with the user\'s own bearer token, runs the product\'s assistant workflow once (POST /v1/executions with only {workflow_id, idempotency_key, async, input}), reads GET /v1/budget again; a second signed-in user of the same app reads its own budget.',
    expected: '"GET /v1/budget returns {usedToday, dailyLimit, day, resetsAt} for the product\'s assistant workflow." "It then reserves one unit per caller and local day" "On success SubKit commits the unit if commit_when is true." "A successful run\'s sensitive result contains usage: {usedToday, dailyLimit}."',
    source_proof: { path: 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md', line: 108, url: chapterUrl(108),
      excerpt: '`GET /v1/budget` returns `{usedToday, dailyLimit, day, resetsAt}` for the product\'s assistant workflow.' },
    contract: 'features/QA-8-new-journeys-per-user-daily-quota/spec.md AC-1, AC-3; design.md row J7' };
  const issuer = await startIssuer();
  await runJourney(row, async () => {
    const { key, whoami } = await journey.owner();
    const product = 'qa-app';
    const workflow = await journey.publishProductWorkflow(key, product, quotaWorkflow);
    await journey.configureProduct(key, { issuer, product, audience: 'qa-app-audience', workflowId: workflow.id, tenantSlug: whoami.tenant_slug });
    const user = sub => issuer.mint({ sub, aud: 'qa-app-audience', idp: 'primary', claims: { tier: 'member' } });
    const [a, b] = [randomUUID(), randomUUID()];
    const at = now();
    const before = await journey.budget(user(a));
    const run = await journey.runAsApp(user(a), workflow.id, null, { input: { unit: 'u1', note: 'how much is left?' } });
    const result = run.executionId ? await journey.result(user(a), run.executionId) : null;
    const after = await journey.budget(user(a));
    const other = await journey.budget(user(b));
    const observed = { at, before, run, result, after, other };
    row.observed = observed;
    row.outcome_readback = `budget before ${JSON.stringify(before.body)}; run HTTP ${run.status} ${run.appReadStatus} result HTTP ${result?.status} ${JSON.stringify(result?.body ?? null)}; budget after ${JSON.stringify(after.body)}; second user ${JSON.stringify(other.body)}.`;
    row.status = decide(observed, flipped() ? 'not_counted' : EXPECTATION);
  });
  await issuer.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
