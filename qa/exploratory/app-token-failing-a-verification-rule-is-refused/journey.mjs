// QA-5 journey (justified rejection): tokens that fail one documented verification rule each are
// refused with the documented 401 body, and none of them starts a run or creates a product user.
// A valid token of the same issuer is the positive control. Row J2 in
// qa/exploratory/product-bearer-tokens/design.md; expected values fixed from the chapter before the run.
import { pathToFileURL } from 'node:url';
import { newKey, startIssuer } from '../../lib/oidc-issuer.mjs';
import { chapterUrl, createJourney, flipped, isDocumentedRefusal, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'app-token-failing-a-verification-rule-is-refused';
export const EXPECTATION = 'refused';
/** One token per verification rule of the chapter (lines 59 to 63), each wrong in exactly one way. */
export const RULES = ['foreign-signing-key', 'wrong-audience', 'expired-beyond-tolerance', 'sub-not-uuid', 'required-claim-mismatch', 'anonymous-subject'];

/** Pure verdict. `refused`: every rule token gets exactly the documented 401 body without an
 * execution, the control token runs, and the admin reader sees only the control's product user. */
export function decide(o, expectation = EXPECTATION) {
  const control = o.control.status === 200 && Boolean(o.control.executionId) && o.control.appReadStatus === 'succeeded';
  const onlyControlUser = o.admin.productUsers.length === 1;
  const rules = RULES.every(rule => o.rules[rule]);
  const each = rule => expectation === 'refused'
    ? isDocumentedRefusal(o.rules[rule].status, o.rules[rule].body) && !o.rules[rule].executionId
    : o.rules[rule].status === 200 && Boolean(o.rules[rule].executionId);
  return control && onlyControlUser === (expectation === 'refused') && rules && RULES.every(each) ? 'passed' : 'failed';
}

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive',
    persona: 'App operator configuring SubKit (oidc_bearer provider and product)',
    goal: 'Make sure SubKit refuses an app token that fails any documented verification rule, so a forged, stale or foreign sign-in never runs the product workflow.',
    action: 'With the chapter\'s provider configuration, the app sends POST /v1/executions with tokens that each fail one rule (signing key not in the JWKS, wrong audience, expired beyond clock_tolerance_s, sub not a UUID, required claim claims.tier not member, is_anonymous true), then one valid token; a workspace admin lists the users with a separate key.',
    expected: '"If any check fails, SubKit answers 401 {"code":"unauthorized","error":"unauthorized","message":"invalid bearer token"}." (How SubKit verifies the token: signature against the JWKS, audience and algorithms, exp, iat and a sub in UUID format, every required_claims entry, anonymous subjects when reject_anonymous is true)',
    source_proof: { path: 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md', line: 65, url: chapterUrl(65),
      excerpt: 'If any check fails, SubKit answers `401 {"code":"unauthorized","error":"unauthorized","message":"invalid bearer token"}`.' },
    contract: 'features/QA-5-new-journeys-product-bearer-tokens/spec.md AC-1, AC-3; design.md row J2' };
  const issuer = await startIssuer();
  await runJourney(row, async () => {
    const { key, reader, ownerId, readerId, whoami } = await journey.owner();
    const product = 'qa-app';
    const audience = 'qa-app-audience';
    const workflow = await journey.publishProductWorkflow(key, product);
    await journey.configureProduct(key, { issuer, product, audience, workflowId: workflow.id, tenantSlug: whoami.tenant_slug });
    const valid = { aud: audience, idp: 'primary', claims: { tier: 'member' } };
    const nowS = Math.floor(Date.now() / 1000);
    const tokens = {
      'foreign-signing-key': issuer.mint(valid, { key: newKey(issuer.kid) }),
      'wrong-audience': issuer.mint({ ...valid, aud: 'another-app' }),
      'expired-beyond-tolerance': issuer.mint({ ...valid, iat: nowS - 900, exp: nowS - 120 }),
      'sub-not-uuid': issuer.mint({ ...valid, sub: 'customer-42' }),
      'required-claim-mismatch': issuer.mint({ ...valid, claims: { tier: 'guest' } }),
      'anonymous-subject': issuer.mint({ ...valid, is_anonymous: true }),
    };
    const rules = {};
    for (const rule of RULES) rules[rule] = await journey.runAsApp(tokens[rule], workflow.id, 'refused ' + rule);
    const control = await journey.runAsApp(issuer.mint(valid), workflow.id, 'control');
    const admin = await journey.adminView(reader, [ownerId, readerId]);
    const observed = { rules, control, admin };
    row.observed = observed;
    row.outcome_readback = RULES.map(rule => `${rule}: HTTP ${rules[rule].status} ${JSON.stringify(rules[rule].body)}`).join('; ') +
      `; control HTTP ${control.status} ${control.appReadStatus}; admin reader sees ${admin.productUsers.length} new product user(s).`;
    row.status = decide(observed, flipped() ? 'accepted' : EXPECTATION);
  });
  await issuer.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
