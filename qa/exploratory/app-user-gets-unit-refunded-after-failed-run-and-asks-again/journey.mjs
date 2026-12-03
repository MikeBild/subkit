// QA-8 journey (recovery after a failure): the assistant fails for a signed-in app user before
// anything billable succeeded; the app reads the documented error code, the unit is refunded, and
// the user asks again the same day under a daily limit of 1 and gets the answer.
// Row J9 in qa/exploratory/product-bearer-tokens/design.md; expected values fixed before the run.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { startIssuer } from '../../lib/oidc-issuer.mjs';
import { chapterUrl, createJourney, DAILY_QUOTA, flipped, isBudget, now, quotaWorkflow, runJourney, usageOf } from '../../lib/product-journey.mjs';

export const ID = 'app-user-gets-unit-refunded-after-failed-run-and-asks-again';
export const EXPECTATION = 'recovers';

/** Pure verdict. `recovers`: the failing run ends `failed` and the app's read carries `execution_id`
 * and `error: {code}`; the budget then reads 0 of 1 (refunded); the retry of the same unit with a
 * new idempotency_key runs to its answer with `usage {usedToday: 1, dailyLimit: 1}`; the budget
 * reads 1 of 1. `kept_charge`: the failed run kept the unit (budget 1 of 1 or the retry gets 429). */
export function decide(o, expectation = EXPECTATION) {
  const read = o.failed.appRead ?? {};
  const failedRead = Boolean(o.failed.executionId) && o.failed.appReadStatus === 'failed' &&
    read.execution_id === o.failed.executionId && typeof read.error?.code === 'string' && read.error.code.length > 0;
  const usage = usageOf(o.result);
  const answered = o.retry.status === 200 && Boolean(o.retry.executionId) && o.retry.executionId !== o.failed.executionId &&
    o.retry.appReadStatus === 'succeeded' && String(o.retry.body?.output?.result_markdown).startsWith(o.marker) &&
    usage?.usedToday === 1 && usage?.dailyLimit === DAILY_QUOTA.limit;
  const recovers = failedRead && isBudget(o.refunded, 0, o.at) && answered && isBudget(o.after, 1, o.at);
  const keptCharge = failedRead && (isBudget(o.refunded, 1, o.at) || o.retry.status === 429);
  return (expectation === 'recovers' ? recovers : keptCharge) ? 'passed' : 'failed';
}

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive',
    persona: 'Signed-in app end user (native app or portal of the app operator)',
    goal: 'When the assistant fails before anything billable succeeded, keep the day\'s allowance and ask again the same day.',
    action: 'With a daily limit of 1, user A asks with an input that makes the workflow fail (unit u1); the app reads the failed run with GET /v1/executions/{id} and the budget with GET /v1/budget; A asks the same unit again with a new idempotency_key and the app reads the budget again.',
    expected: '"A failed, aborted or timed-out run gets the unit refunded only under three conditions: no billable request was sent, no billable step succeeded, and no other run of the unit is active." "GET /v1/executions/{id} also returns execution_id and error: {code} for failed or timed-out runs." "A successful run\'s sensitive result contains usage: {usedToday, dailyLimit}."',
    source_proof: { path: 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md', line: 101, url: chapterUrl(101),
      excerpt: 'A failed, aborted or timed-out run gets the unit refunded only under three conditions: no billable request was sent, no billable step succeeded, and no other run of the unit is active.' },
    contract: 'features/QA-8-new-journeys-per-user-daily-quota/spec.md AC-1, AC-3; design.md row J9' };
  const issuer = await startIssuer();
  await runJourney(row, async () => {
    const { key, whoami } = await journey.owner();
    const product = 'qa-app';
    const workflow = await journey.publishProductWorkflow(key, product, quotaWorkflow);
    await journey.configureProduct(key, { issuer, product, audience: 'qa-app-audience', workflowId: workflow.id, tenantSlug: whoami.tenant_slug });
    const token = issuer.mint({ sub: randomUUID(), aud: 'qa-app-audience', idp: 'primary', claims: { tier: 'member' } });
    const at = now();
    const failed = await journey.runAsApp(token, workflow.id, null, { input: { unit: 'u1', note: 'fail' } });
    const refunded = await journey.budget(token);
    const retry = await journey.runAsApp(token, workflow.id, null, { input: { unit: 'u1', note: 'asking again' } });
    const result = retry.executionId ? await journey.result(token, retry.executionId) : null;
    const after = await journey.budget(token);
    const observed = { at, failed, refunded, retry, result, after, marker: workflow.marker };
    row.observed = observed;
    row.outcome_readback = `failing run HTTP ${failed.status}, app read ${failed.appReadStatus} error ${JSON.stringify(failed.appRead?.error ?? null)}; budget after failure ${JSON.stringify(refunded.body)}; retry HTTP ${retry.status} ${retry.appReadStatus} result HTTP ${result?.status} ${JSON.stringify(result?.body ?? null)}; budget after retry ${JSON.stringify(after.body)}.`;
    row.status = decide(observed, flipped() ? 'kept_charge' : EXPECTATION);
  });
  await issuer.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
