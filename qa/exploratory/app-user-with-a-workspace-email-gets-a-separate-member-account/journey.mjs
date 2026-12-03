// QA-7 journey (success): an app user whose token carries the same email as a workspace admin gets
// their own member account with a placeholder address; the admin account is never linked, and the
// token cannot read the workspace's users. Row J6 in qa/exploratory/product-bearer-tokens/design.md;
// expected values fixed from the chapter before the run.
import { pathToFileURL } from 'node:url';
import { startIssuer } from '../../lib/oidc-issuer.mjs';
import { chapterUrl, createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'app-user-with-a-workspace-email-gets-a-separate-member-account';
export const EXPECTATION = 'separate';
export const ADMIN_EMAIL = 'qa-usage-reader@example.test';

/** Pure verdict. `separate`: the run succeeds, exactly one new user exists, it is a member and does not
 * carry the admin's address, the admin keeps its role and address, and the token is refused the user
 * list. `linked` (flipped): the run is attributed to the admin account and no new user exists. */
export function decide(o, expectation = EXPECTATION) {
  const run = o.run.status === 200 && Boolean(o.run.executionId) && o.run.appReadStatus === 'succeeded';
  const admin = o.admin.reader.role === 'admin' && o.admin.reader.email === ADMIN_EMAIL;
  const separate = o.admin.newUsers.length === 1 && o.admin.newUsers[0].role === 'member' &&
    o.admin.newUsers[0].email !== ADMIN_EMAIL && [403, 404].includes(o.tokenReadsUsers.status) &&
    !Array.isArray(o.tokenReadsUsers.body?.items ?? o.tokenReadsUsers.body);
  const linked = o.admin.newUsers.length === 0 && o.tokenReadsUsers.status === 200;
  return run && admin && (expectation === 'separate' ? separate : linked) ? 'passed' : 'failed';
}

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive',
    persona: 'Signed-in app end user (native app or portal of the app operator)',
    goal: 'Signing in to the app with the same email as a workspace admin gives the app user their own limited account, never the admin\'s.',
    action: 'A verified ES256 token whose email claim (email_verified true) is a workspace admin\'s address runs the product workflow and then requests GET /v1/identity/users; the admin lists the users and its own entry with its own API key.',
    expected: '"On a subject\'s first verified token, SubKit creates a product user. It gets the built-in member role, a placeholder address and an identity binding to the provider, issuer and product; email addresses are never linked." (What a product caller may do)',
    source_proof: { path: 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md', line: 69, url: chapterUrl(69),
      excerpt: 'It gets the built-in member role, a placeholder address and an identity binding to the provider, issuer and product; email addresses are never linked.' },
    contract: 'features/QA-7-new-journeys-product-caller-limits/spec.md AC-1, AC-3; design.md row J6' };
  const issuer = await startIssuer();
  await runJourney(row, async () => {
    const { key, reader, ownerId, readerId, whoami } = await journey.owner();
    const product = 'qa-app';
    const audience = 'qa-app-audience';
    const workflow = await journey.publishProductWorkflow(key, product);
    await journey.configureProduct(key, { issuer, product, audience, workflowId: workflow.id, tenantSlug: whoami.tenant_slug });
    const token = issuer.mint({ aud: audience, idp: 'primary', claims: { tier: 'member' }, email: ADMIN_EMAIL, email_verified: true });
    const run = await journey.runAsApp(token, workflow.id, 'same email as the admin');
    const users = await journey.api('/v1/identity/users', { key: token });
    const tokenReadsUsers = { status: users.status, body: users.result };
    const listed = await journey.ok('/v1/identity/users', { key: reader });
    const all = (listed.items ?? listed.users ?? listed).map(user => ({ id: user.id, role: user.role ?? user.role_name ?? null, email: user.email ?? null }));
    const me = all.find(user => user.id === readerId) ?? {};
    const admin = { reader: { role: me.role, email: me.email },
      newUsers: all.filter(user => ![ownerId, readerId].includes(user.id)).map(({ role, email }) => ({ role, email })) };
    const observed = { run, tokenReadsUsers: { status: tokenReadsUsers.status, body: { code: tokenReadsUsers.body?.code ?? null } }, admin };
    row.observed = observed;
    row.outcome_readback = `App call HTTP ${run.status}, app readback ${run.appReadStatus}; token reads users: HTTP ${tokenReadsUsers.status} ${tokenReadsUsers.body?.code ?? ''}; admin reader sees itself as ${me.role} <${me.email}> and ${admin.newUsers.length} new user(s) ${JSON.stringify(admin.newUsers)}.`;
    row.status = decide(observed, flipped() ? 'linked' : EXPECTATION);
  });
  await issuer.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
