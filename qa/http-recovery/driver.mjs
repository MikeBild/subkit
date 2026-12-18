import { readFileSync, writeFileSync } from 'node:fs';
import { receipt } from './receipt.mjs';
let error;
try {
  await import(`../exploratory/${process.env.QA_RECOVERY_DRIVER}/journey.mjs`);
} catch (failure) {
  error = `${failure.name}: ${failure.message}`;
  process.exitCode = 1;
}
let observation;
try { observation = JSON.parse(readFileSync(process.env.QA_OPERATOR_OUTPUT + '/result.json', 'utf8')); } catch {}
writeFileSync(process.env.QA_OPERATOR_OUTPUT + '/spec-results.json',
  JSON.stringify(receipt(process.env.QA_RECOVERY_ID, observation, error), null, 2));
