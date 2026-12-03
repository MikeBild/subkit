// QA-8 journey (justified rejection): a signed-in app user has used today's only unit. The app's
// retry of the same request (lost response) replays the paid run, a new question is refused with
// the documented 429 and usage and starts no run, and a second user of the app is not affected.
// Row J8 in qa/exploratory/product-bearer-tokens/design.md; expected values fixed before the run.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { startIssuer } from '../../lib/oidc-issuer.mjs';
import { chapterUrl, createJourney, DAILY_QUOTA, flipped, isBudget, now, quotaWorkflow, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'app-user-over-daily-quota-keeps-paid-answer-and-is-refused';
export const EXPECTATION = 'refused';

const ran = run => [200, 201].includes(run.status) && Boolean(run.executionId) && run.appReadStatus === 'succeeded';
/** Pure verdict. `refused`: the first question runs; the replay returns the same execution with
 * `idempotent_replay: true` (not a 429); the new question gets exactly the documented 429 body with
 * `usage {usedToday: 1, dailyLimit: 1}` and no execution; user B runs; A's budget stays 1 of 1.
 * `charged_again`: the replay or the new question is admitted as a new, charged run. */
export function decide(o, expectation = EXPECTATION) {
  const replayed = [200, 202].includes(o.replay.status) && o.replay.body?.idempotent_replay === true &&
    o.replay.executionId === o.first.executionId;
  const b = o.over.body ?? {};
  const refusedOver = o.over.status === 429 && b.error === 'rate-limited' && b.code === 'rate_limited' &&
    typeof b.message === 'string' && b.usage?.usedToday === 1 && b.usage?.dailyLimit === DAILY_QUOTA.limit && !o.over.executionId;
  const refused = ran(o.first) && replayed && refusedOver && ran(o.other) && o.other.executionId !== o.first.executionId &&
    isBudget(o.budgetA, 1, o.at) && isBudget(o.budgetB, 1, o.at);
  const chargedAgain = ran(o.first) && (ran(o.over) || (Boolean(o.replay.executionId) && o.replay.executionId !== o.first.executionId));
  return (expectation === 'refused' ? refused : chargedAgain) ? 'passed' : 'failed';
}

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive',
    persona: 'Signed-in app end user (native app or portal of the app operator)',
    goal: 'After the day\'s allowance is used, still get the answer already paid for after a lost response, be refused a new question with the usage, and leave other users of the app unaffected.',
    action: 'With a daily limit of 1, user A asks once (unit u1) with the app\'s bearer token; the app repeats the same request with the same idempotency_key; A asks a new question (unit u2); user B asks (unit u1); the app reads GET /v1/budget for A and B.',
    expected: '"It then reserves one unit per caller and local day, in the same transaction that creates the execution, and only after the idempotency replay check. A replay therefore never charges." "Refusals create no execution: 429 {"error":"rate-limited","code":"rate_limited","message":"…","usage":{"usedToday":50,"dailyLimit":50}} when the day is used up"',
    source_proof: { path: 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md', line: 86, url: chapterUrl(86),
      excerpt: 'It then reserves one unit per caller and local day, in the same transaction that creates the execution, and only after the idempotency replay check. A replay therefore never charges.' },
    contract: 'features/QA-8-new-journeys-per-user-daily-quota/spec.md AC-1, AC-3; design.md row J8' };
  const issuer = await startIssuer();
  await runJourney(row, async () => {
    const { key, whoami } = await journey.owner();
    const product = 'qa-app';
    const workflow = await journey.publishProductWorkflow(key, product, quotaWorkflow);
    await journey.configureProduct(key, { issuer, product, audience: 'qa-app-audience', workflowId: workflow.id, tenantSlug: whoami.tenant_slug });
    const user = sub => issuer.mint({ sub, aud: 'qa-app-audience', idp: 'primary', claims: { tier: 'member' } });
    const [a, b] = [randomUUID(), randomUUID()];
    const at = now();
    const firstKey = randomUUID();
    const first = await journey.runAsApp(user(a), workflow.id, null, { input: { unit: 'u1', note: 'first question' }, idempotencyKey: firstKey });
    const replay = await journey.runAsApp(user(a), workflow.id, null, { input: { unit: 'u1', note: 'first question' }, idempotencyKey: firstKey });
    const over = await journey.runAsApp(user(a), workflow.id, null, { input: { unit: 'u2', note: 'second question' } });
    const other = await journey.runAsApp(user(b), workflow.id, null, { input: { unit: 'u1', note: 'another user' } });
    const budgetA = await journey.budget(user(a));
    const budgetB = await journey.budget(user(b));
    const observed = { at, first, replay, over, other, budgetA, budgetB };
    row.observed = observed;
    row.outcome_readback = `first HTTP ${first.status} ${first.appReadStatus}; replay HTTP ${replay.status} idempotent_replay ${replay.body?.idempotent_replay} same execution ${replay.executionId === first.executionId}; new question HTTP ${over.status} ${JSON.stringify(over.body)}; user B HTTP ${other.status} ${other.appReadStatus}; budget A ${JSON.stringify(budgetA.body)}, B ${JSON.stringify(budgetB.body)}.`;
    row.status = decide(observed, flipped() ? 'charged_again' : EXPECTATION);
  });
  await issuer.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
