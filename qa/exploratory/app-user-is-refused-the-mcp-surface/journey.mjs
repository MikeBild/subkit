// QA-7 journey (justified rejection): a signed-in app user's verified token never opens SubKit's MCP
// surface (`/mcp` answers 403 product_caller_forbidden), while the product workflow still runs for
// them. Row J4 in qa/exploratory/product-bearer-tokens/design.md; expected values fixed before the run.
import { pathToFileURL } from 'node:url';
import { startIssuer } from '../../lib/oidc-issuer.mjs';
import { chapterUrl, createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'app-user-is-refused-the-mcp-surface';
export const EXPECTATION = 'refused';
export const MCP_CALLS = ['initialize', 'tools/list'];

/** The fixed rows of design.md J4 in order: each MCP call (status, code, no MCP result), then the
 * control run. "`403 product_caller_forbidden`" is the refusal code, as everywhere in the chapter
 * (`hold_writes: true` answers `403 product_preparation_forbidden` in `code`); the identifier only
 * in `message` does not keep the promise. */
export function rows(o, expectation = EXPECTATION) {
  const mcp = MCP_CALLS.flatMap(call => {
    const r = o.mcp[call] ?? {};
    return expectation === 'refused'
      ? [{ row: `${call}: HTTP status`, expected: 403, actual: r.status ?? null },
         { row: `${call}: code`, expected: 'product_caller_forbidden', actual: r.body?.code ?? null },
         { row: `${call}: no MCP result`, expected: false, actual: Boolean(r.body?.result) }]
      : [{ row: `${call}: HTTP status`, expected: 200, actual: r.status ?? null },
         { row: `${call}: MCP result`, expected: true, actual: Boolean(r.body?.result) }];
  });
  const c = o.control ?? {};
  return [...mcp,
    { row: 'control: HTTP status', expected: 200, actual: c.status ?? null },
    { row: 'control: execution id', expected: true, actual: Boolean(c.executionId) },
    { row: 'control: app read status', expected: 'succeeded', actual: c.appReadStatus ?? null }];
}

/** The first row whose actual value differs from the expected one, or null. */
export const firstDeviation = (o, expectation = EXPECTATION) =>
  rows(o, expectation).find(r => r.actual !== r.expected) ?? null;

/** Pure verdict. `refused`: every MCP call gets 403 with code product_caller_forbidden and no MCP
 * result, and the control run of the product workflow succeeds for the same token. */
export const decide = (o, expectation = EXPECTATION) => firstDeviation(o, expectation) ? 'failed' : 'passed';

async function main() {
  const journey = createJourney(ID);
  const row = { id: ID, status: 'inconclusive',
    persona: 'Signed-in app end user (native app or portal of the app operator)',
    goal: 'An app user\'s sign-in never opens SubKit\'s MCP surface, while the product workflow still runs for them.',
    action: 'With a verified ES256 token of the chapter\'s oidc_bearer provider the app user sends POST /mcp (JSON-RPC initialize, then tools/list), then the app\'s normal POST /v1/executions as control; the Engine log is checked independently.',
    expected: '"No MCP surface: /mcp answers 403 product_caller_forbidden, and the tool dispatcher refuses every tool outside those three permissions with policy_denied." (What a product caller may do)',
    source_proof: { path: 'apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md', line: 73, url: chapterUrl(73),
      excerpt: 'No MCP surface: `/mcp` answers `403 product_caller_forbidden`' },
    contract: 'features/QA-7-new-journeys-product-caller-limits/spec.md AC-1, AC-3; design.md row J4' };
  const issuer = await startIssuer();
  await runJourney(row, async () => {
    const { key, whoami } = await journey.owner();
    const product = 'qa-app';
    const audience = 'qa-app-audience';
    const workflow = await journey.publishProductWorkflow(key, product);
    await journey.configureProduct(key, { issuer, product, audience, workflowId: workflow.id, tenantSlug: whoami.tenant_slug });
    const token = issuer.mint({ aud: audience, idp: 'primary', claims: { tier: 'member' } });
    const mcp = {};
    for (const [index, method] of MCP_CALLS.entries()) {
      const params = method === 'initialize'
        ? { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'qa-app', version: '1' } } : {};
      const { status, result } = await journey.api('/mcp', { key: token, method: 'POST',
        headers: { accept: 'application/json, text/event-stream' },
        body: { jsonrpc: '2.0', id: index + 1, method, params } });
      mcp[method] = { status, body: result };
    }
    const control = await journey.runAsApp(token, workflow.id, 'control after MCP');
    const observed = { mcp, control };
    row.observed = observed;
    row.outcome_readback = MCP_CALLS.map(call => `${call}: HTTP ${mcp[call].status} ${JSON.stringify(mcp[call].body)}`).join('; ') +
      `; control HTTP ${control.status} ${control.appReadStatus}.`;
    const expectation = flipped() ? 'accepted' : EXPECTATION;
    row.deviation = firstDeviation(observed, expectation);
    row.status = decide(observed, expectation);
  });
  await issuer.close();
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
