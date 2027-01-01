// Can this checkout start the Cockpit browser? Exit 0, or exit 77 with the cause on stdout.
// It loads Playwright the way the journeys do: QA_PLAYWRIGHT_MODULE, otherwise the package
// installed for qa/ (npm ci --prefix qa).
import { accessSync, constants } from 'node:fs';

const { QA_CHROMIUM_EXECUTABLE: executable, QA_PLAYWRIGHT_MODULE: module } = process.env;

function unavailable(cause) {
  console.log(cause);
  process.exit(77);
}

const reason = error => String(error?.message ?? error).split('\n')[0];

function assertExecutable(path, source, remedy) {
  try {
    accessSync(path, constants.X_OK);
  } catch (error) {
    unavailable(source + ' cannot be executed (' + reason(error) + '). ' + remedy);
  }
}

if (executable) {
  assertExecutable(executable, 'QA_CHROMIUM_EXECUTABLE', 'Point it at an installed Chromium.');
}

let chromium;
try {
  ({ chromium } = await import(module ?? 'playwright'));
  if (!chromium) throw new Error('the module does not export chromium');
} catch (error) {
  unavailable((module === undefined ? 'Playwright' : 'Playwright from QA_PLAYWRIGHT_MODULE=' + module)
    + ' cannot be loaded (' + reason(error) + '). Run npm ci --prefix qa or set QA_PLAYWRIGHT_MODULE.');
}

if (!executable) {
  assertExecutable(chromium.executablePath(), "Playwright's own Chromium",
    'Run qa/node_modules/.bin/playwright install chromium or set QA_CHROMIUM_EXECUTABLE.');
}
