import { writeFileSync, readFileSync, rmSync, accessSync, constants } from 'node:fs';
import { budgetReceipt, marquesasWindow } from './decisions.mjs';
const mode = process.env.QA_BUDGET_CASE;
const output = process.env.QA_OPERATOR_OUTPUT;
const ids = JSON.parse(process.env.QA_BUDGET_IDS);
if (process.argv.includes('--blocked')) {
  writeFileSync(output + '/spec-results.json', JSON.stringify({cases: ids.map(id => ({
    id, status: 'blocked', reason: process.env.QA_BUDGET_BLOCK_REASON,
  }))}));
  process.exit(0);
}
if (process.argv.includes('--preflight')) {
  for (const name of ['spec-results.json', 'result.json', 'runtime.jsonl', 'engine-http.jsonl', 'teardown.json'])
    rmSync(output + '/' + name, {force: true});
  const executable = process.env.QA_CHROMIUM_EXECUTABLE ?? process.env.QA_CHROMIUM ?? '/usr/bin/chromium';
  try {
    accessSync(executable, constants.X_OK);
    const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
    const browser = await chromium.launch({executablePath: executable});
    await browser.close();
  } catch (error) {
    writeFileSync(output + '/spec-results.json', JSON.stringify({cases: ids.map(id => ({
      id, status: 'blocked', reason: `Browser prerequisite unavailable (${executable}): ${error.message}`,
    }))}));
    process.exit(77);
  }
}
if (mode === 'local-midnight') {
  const window = marquesasWindow(new Date());
  if (window.status === 'blocked') {
    writeFileSync(output + '/spec-results.json', JSON.stringify({cases: ids.map(id => ({
      id, status: 'blocked', reason: `Requires different UTC and Pacific/Marquesas dates. Next window: ${window.nextWindow} to 09:30 UTC exclusive. An in-window pass is required before acceptance.`,
    }))}));
    process.exit(0);
  }
}
if (process.argv.includes('--preflight')) process.exit(0);
let failure;
try {
  await import(`../exploratory/operator-caller-budget-${mode}/journey.mjs`);
} catch (error) {
  failure = error;
}
let observation;
try { observation = JSON.parse(readFileSync(output + '/result.json', 'utf8')); } catch {}
const receipt = budgetReceipt(ids, observation);
// An interrupted journey has not established its complete criterion.
if (failure) {
  for (const row of receipt.cases) {
    if (row.status !== 'failed') {
      row.status = 'inconclusive';
      row.actual = `Journey interrupted: ${failure.name}: ${failure.message}`;
    }
  }
}
writeFileSync(output + '/spec-results.json', JSON.stringify(receipt, null, 2));
if (failure) console.error(failure);
