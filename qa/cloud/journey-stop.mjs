// Preloaded into a managed journey: an uncaught error leaves the harness line that stopped it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const file = process.env.QA_STOP_FILE;

function lineOf(path, number) {
  try {
    return readFileSync(path, 'utf8').split('\n')[number - 1].trim().slice(0, 160);
  } catch {
    return '';
  }
}

if (file && /[\\/]qa[\\/].*\.m?js$/.test(process.argv[1] ?? ''))
  process.on('uncaughtExceptionMonitor', error => {
    if (existsSync(file)) return;
    const frames = [...String(error?.stack).matchAll(/(?:file:\/\/)?(\/[^\s():]*\/qa\/[^\s():]+):(\d+)/g)]
      .map(([, path, line]) => ({ path: decodeURIComponent(path), line: Number(line) }));
    // The outermost frame is the step of the journey; the inner ones are its helpers.
    const step = frames.at(-1);
    writeFileSync(file, JSON.stringify({
      stopped_at: step ? `${basename(step.path)}:${step.line} ${lineOf(step.path, step.line)}`.trim() : basename(process.argv[1]),
      error: String(error?.message ?? error).split('\n').slice(0, 4).join(' ').slice(0, 1000),
    }) + '\n');
  });
