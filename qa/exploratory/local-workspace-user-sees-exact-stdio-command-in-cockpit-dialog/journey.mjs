// QA-10 journey J6a (AC-7, Cockpit): on the local workspace engine (the deployment of SubKit Desktop), the
// Cockpit's connector page and its approval dialog show the exact command of a stdio MCP connector, and
// nothing starts while the dialog is open; only "Allow" starts it. Row J6a in
// features/QA-10-1330-mcp-stdio/design.md. Expected values fixed before the run from the chapter
// "Connect local services" (v13.3.0).
import { randomUUID } from 'node:crypto';
import { openConnectors, withCockpitPage } from '../../lib/stdio-cockpit.mjs';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';
import { decideCockpitDialog, assertionSource, sourceProof, stdioSteps } from '../../lib/stdio-journey.mjs';

export const ID = 'local-workspace-user-sees-exact-stdio-command-in-cockpit-dialog';
export const EXPECTATION = 'exact';

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Cockpit in Chromium (Playwright), Engine HTTP API for setup and readback';
  const row = { id: ID, status: 'inconclusive', persona: 'Desktop user',
    goal: 'See exactly which program, arguments, environment variable names and folder SubKit will run before I allow a local MCP server, and know that nothing runs before I do.',
    action: 'Open the stdio connector in the Cockpit (/cockpit/connectors/{id}), read the banner, choose "Allow", read the approval dialog, then choose "Allow" in the dialog.',
    expected: '"The confirmation dialog shows the full command: program, arguments, names of the environment variables and working folder." "SubKit starts a command only after a person has confirmed it. The chat and the Cockpit may enter a command, but they do not start it."',
    source_proof: assertionSource(new URL('../../lib/stdio-journey.mjs', import.meta.url), 'return shown && !startedEarly'),
    expected_source: sourceProof(94, 'The confirmation dialog shows the full command: program, arguments, names of the environment variables and working folder.'),
    further_sources: [sourceProof(90, 'SubKit starts a command only after a person has confirmed it. The chat and the Cockpit may enter a command, but they do not start it.'),
      sourceProof(93, 'The person who entered or changed the command cannot confirm it themselves. The exception is the local workspace in SubKit Desktop, where you are the only person.')],
    runner: 'Linux signed standalone Engine in SUBKIT_DEPLOYMENT_MODE=local_workspace with headless Chromium (bulk retest); the macOS Desktop variant is the nightly-desktop-macos entry',
    second_channel: 'process list (ps), the fixture\'s own start record, connector readback and audit trail with the admin reader\'s separate key, the Engine\'s command line from the 409 readback, Engine log',
    contract: 'features/QA-10-1330-mcp-stdio/spec.md AC-7; design.md row J6a' };
  await runJourney(row, async () => {
    const { key, reader, ownerId } = await journey.owner();
    const stdio = stdioSteps(journey, process.env.QA_RUNTIME + '/stdio-starts.jsonl');
    const env = { QA_STDIO_TOKEN: 'qa-token-' + randomUUID().slice(0, 12) };
    const cwd = process.env.QA_RUNTIME;
    const spec = stdio.mcp({ nonce: 'qa-stdio-' + randomUUID().slice(0, 8), env, cwd });
    const line = stdio.commandLine(spec);
    const connector = await stdio.create(key, 'qa-env-dump-cockpit', spec);
    const shown = await stdio.shown(key, connector.id);
    await withCockpitPage(journey, async (page, cockpit) => {
      const shot = name => page.screenshot({ path: process.env.QA_RESULTS + '/' + name + '.jpg',
        type: 'jpeg', quality: 70, animations: 'disabled' });
      await openConnectors(page, cockpit + '/connectors/' + connector.id, page.getByTestId('connector-command-unconfirmed'));
      const bannerLine = (await page.getByTestId('connector-command-unconfirmed-line').innerText()).trim();
      await page.getByTestId('connector-command-unconfirmed-allow').click();
      const dialogBox = page.getByTestId('connector-command-confirm');
      await dialogBox.waitFor();
      const dialogLine = (await page.getByTestId('connector-command-confirm-line').innerText()).trim();
      await delay(1500);
      const dialog = { line: dialogLine, starts: stdio.starts().length, processes: stdio.processes(line) };
      await shot('cockpit-dialog');
      const before_allow = { starts: stdio.starts().length };
      await page.getByTestId('connector-command-confirm-allow').click();
      await dialogBox.waitFor({ state: 'hidden' });
      let starts = stdio.starts().length;
      for (let i = 0; i < 30 && starts === 0; i++) { await delay(500); starts = stdio.starts().length; }
      await shot('cockpit-after-allow');
      const after = { dialog_closed: !(await dialogBox.isVisible()), starts, ...(await stdio.state(reader, connector.id)) };
      const audit = await stdio.audit(reader, connector.id);
      const observed = { shown: { status: shown.status, code: shown.code, command_line: shown.command_line, command_hash: shown.command_hash },
        env: { QA_STDIO_MARKER: spec.env.QA_STDIO_MARKER, ...env }, cwd, banner: { line: bannerLine }, dialog, before_allow, after,
        confirmer_id: ownerId, audit };
      row.observed = { ...observed, env: Object.keys(observed.env) };
      row.outcome_readback = `engine command ${shown.status} "${shown.command_line}"; banner "${bannerLine}"; dialog "${dialogLine}"; while open: ${dialog.starts} starts, ${dialog.processes.length} processes; after Allow: dialog closed ${after.dialog_closed}, ${after.starts} starts, hash kept ${after.confirmed_command_hash === shown.command_hash}, audit ${audit.map(a => a.action).join(', ')}.`;
      row.status = decideCockpitDialog(observed, flipped() ? 'starts_on_open' : EXPECTATION);
    });
  });
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
