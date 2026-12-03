// QA-5 journey (recovery after a failure): the app user's token has expired beyond the clock
// tolerance and is refused; the app signs the same user in again and the same request runs, under
// the same product account. Row J3 in qa/exploratory/product-bearer-tokens/design.md; expected
// values fixed from the chapter before the run. Expiry is set by the issuer, never by waiting.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { startIssuer } from '../../lib/oidc-issuer.mjs';
import { chapterUrl, createJourney, flipped, isDocumentedRefusal, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'app-user-signs-in-again-after-expired-token';
export const EXPECTATION = 'recovers';

/** Pure verdict. `recovers`: the expired token gets the documented 401 without a run, a token that
 * expired inside clock_tolerance_s and the fresh token of the same subject both run, and the admin
 * reader sees exactly one product user (the subject is bound once, not per token). */
export function decide(o, expectation = EXPECTATION) {
  const refusedFirst = isDocumentedRefusal(o.expired.status, o.expired.body) && !o.expired.executionId;
  const runs = run => run.status === 200 && Boolean(run.executionId) && run.appReadStatus === 'succeeded';
  const recovered = refusedFirst && runs(o.tolerated) && runs(o.fresh) && o.tolerated.executionId !== o.fresh.executionId &&
    o.admin.productUsers.length === 1 && o.admin.productUsers[0].role === 'member';
  const stuck = o.fresh.status === 401 && !o.fresh.executionId;
  return (expectation === 'recovers' ? recovered : stuck) ? 'passed' : 'failed';
}

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive',
    persona: 'Signed-in app end user (native app or portal of the app operator)',
    goal: 'Keep using the app after its sign-in has gone stale: a refused expired token must not lock the user out or split their account.',
    action: 'The app sends POST /v1/executions with the user\'s token that expired 120 s ago (clock_tolerance_s is 30), then with a token of the same subject that expired 10 s ago, then signs the user in again and repeats the request with the fresh token; a workspace admin lists the users with a separate key.',
    expected: '"SubKit then verifies: ... exp, iat and a sub in UUID format" with "clock_tolerance_s": 30, and "If any check fails, SubKit answers 401 {"code":"unauthorized","error":"unauthorized","message":"invalid bearer token"}." "On a subject\'s first verified token, SubKit creates a product user."',
    source_proof: { path: 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md', line: 61, url: chapterUrl(61),
      excerpt: '- `exp`, `iat` and a `sub` in UUID format,' },
    contract: 'features/QA-5-new-journeys-product-bearer-tokens/spec.md AC-1, AC-3; design.md row J3' };
  const issuer = await startIssuer();
  await runJourney(row, async () => {
    const { key, reader, ownerId, readerId, whoami } = await journey.owner();
    const product = 'qa-app';
    const workflow = await journey.publishProductWorkflow(key, product);
    await journey.configureProduct(key, { issuer, product, audience: 'qa-app-audience', workflowId: workflow.id, tenantSlug: whoami.tenant_slug });
    const user = { sub: randomUUID(), aud: 'qa-app-audience', idp: 'primary', claims: { tier: 'member' } };
    const nowS = Math.floor(Date.now() / 1000);
    const expired = await journey.runAsApp(issuer.mint({ ...user, iat: nowS - 900, exp: nowS - 120 }), workflow.id, 'stale sign-in');
    const tolerated = await journey.runAsApp(issuer.mint({ ...user, iat: nowS - 900, exp: nowS - 10 }), workflow.id, 'inside tolerance');
    const fresh = await journey.runAsApp(issuer.mint(user), workflow.id, 'signed in again');
    const admin = await journey.adminView(reader, [ownerId, readerId]);
    const observed = { expired, tolerated, fresh, admin };
    row.observed = observed;
    row.outcome_readback = `expired 120 s: HTTP ${expired.status} ${JSON.stringify(expired.body)}; expired 10 s: HTTP ${tolerated.status} ${tolerated.appReadStatus}; fresh: HTTP ${fresh.status} ${fresh.appReadStatus}; admin reader sees ${admin.productUsers.length} product user(s) ${JSON.stringify(admin.productUsers.map(u => u.role))}.`;
    row.status = decide(observed, flipped() ? 'stuck' : EXPECTATION);
  });
  await issuer.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
