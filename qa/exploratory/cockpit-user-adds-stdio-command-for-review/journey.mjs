// Test the creation path separately: a wizard save failure must not hide the existing-connector dialog result.
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';
import { openConnectors, withCockpitPage } from '../../lib/stdio-cockpit.mjs';
import { assertionSource, sourceProof } from '../../lib/stdio-journey.mjs';

export const ID = 'cockpit-user-adds-stdio-command-for-review';

export function firstDeviation(o, flip = false) {
  if (!o.control) return 'The independent reader could not find the API control connector';
  if (o.status !== 201) return 'Wizard save HTTP ' + o.status + ' ' + (o.code ?? '') + ' ' + JSON.stringify(o.fieldErrors ?? {});
  if (!o.exactConfig) return 'The saved command and arguments differ from the form';
  if (flip) return o.confirmed ? null : 'Flipped expectation required an already confirmed command';
  if (o.confirmed || !o.ask) return 'The saved command is not awaiting review with its exact arguments';
  return null;
}

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Cockpit in Chromium, Engine HTTP API for the creation control and readback';
  const row = { id: ID, status: 'inconclusive', persona: 'Desktop user',
    goal: 'Save a local MCP server by command in the connector wizard and review it before allowing it.',
    action: 'Choose Add connector, Set up by hand, MCP server and Local command. Enter the fixture program and arguments, then choose Next and Connect.',
    expected: 'The chat and the Cockpit may enter a command, but they do not start it.',
    expected_source: sourceProof(90, 'The chat and the Cockpit may enter a command, but they do not start it.'),
    source_proof: assertionSource(import.meta.url, 'if (!o.exactConfig)'),
    runner: 'bulk-retest-linux, signed local workspace Engine and Chromium',
    second_channel: 'A separate admin lists both the API control and the wizard connector. Engine log matches the browser save.' };
  await runJourney(row, async () => {
    const { key, reader } = await journey.owner();
    const name = 'local-tools-' + randomUUID().slice(0, 8);
    const args = ['env-dump-mcp.mjs', name];
    const mcp = { transport: 'stdio', auth: { kind: 'none' }, command: 'node', args };
    const control = await journey.ok('/v1/connectors', { key, method: 'POST', body: {
      slug: name + '-control', name: name + '-control', driver: 'mcp', environment: 'prod', auth_type: 'none',
      config: { mcp } } }, [201]);
    await withCockpitPage(journey, async (page, cockpit) => {
      const add = page.getByRole('button', { name: 'Add connector', exact: true }).first();
      await openConnectors(page, cockpit + '/connectors', add);
      await add.click();
      await page.getByTestId('create-connector-manual').click();
      await page.getByTestId('create-connector-target-mcp').click();
      await page.locator('#create-connector-name').fill(name);
      await page.getByTestId('create-connector-source-command').click();
      await page.locator('#create-connector-command').fill(mcp.command);
      await page.locator('#create-connector-args').fill(args.join('\n'));
      const next = page.getByTestId('create-connector-next');
      await next.click();
      const save = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/v1/connectors'));
      await next.click();
      const response = await save, body = await response.json();
      const exact = 'node ' + args.join(' ');
      const confirmation = page.getByTestId('create-connector-confirm-line');
      const alert = page.getByRole('dialog').getByRole('alert');
      if (response.ok()) await confirmation.or(alert).first().waitFor();
      else await alert.waitFor();
      const listed = await journey.ok('/v1/connectors', { key: reader });
      const items = listed.items ?? listed;
      const saved = items.find(c => c.slug === name);
      const stored = saved && await journey.ok('/v1/connectors/' + saved.id, { key: reader });
      const config = stored?.config?.mcp;
      const request = response.request().postDataJSON();
      const o = row.observed = { status: response.status(), code: body.code, fieldErrors: body.details?.fieldErrors,
        request_base_url: Object.hasOwn(request, 'base_url') ? request.base_url : '(omitted)',
        form_command: exact, control: items.some(c => c.id === control.id), found: Boolean(saved),
        exactConfig: config?.command === mcp.command && config.transport === 'stdio' && isDeepStrictEqual(config.args, args),
        confirmed: Boolean(config?.confirmed_command_hash),
        ask: await confirmation.isVisible() && (await confirmation.innerText()).trim() === exact,
        message: await alert.isVisible() ? await alert.innerText() : null };
      row.first_deviation = firstDeviation(o, flipped());
      if (o.status === 400 && o.request_base_url === null && o.fieldErrors?.base_url && !o.found)
        row.finding_title = 'SubKit Cockpit cannot save a local MCP command because the wizard sends a null base URL';
      row.outcome_readback = 'The wizard sent base_url=' + JSON.stringify(o.request_base_url) + ' and received HTTP ' +
        o.status + ' ' + (o.code ?? '') + ' ' + JSON.stringify(o.fieldErrors ?? {}) +
        '. A second admin found the API control: ' + o.control + ', wizard connector: ' + o.found + '.';
      row.status = row.first_deviation ? 'failed' : 'passed';
      const output = process.env.QA_RESULTS;
      writeFileSync(output + '/public-api-payload.json', JSON.stringify(o, null, 2) + '\n');
      const calls = journey.report.http.filter(call => /\/v1\/connectors(?:\/[^/]+)?$/.test(call.path));
      writeFileSync(output + '/public-http-trace.json', JSON.stringify(calls, null, 2) + '\n');
      await page.screenshot({ path: process.env.QA_RESULTS + '/wizard-save.png', animations: 'disabled' });
      await page.setViewportSize({ width: 375, height: 800 });
      await page.screenshot({ path: process.env.QA_RESULTS + '/wizard-save-375.png', animations: 'disabled' });
    });
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
