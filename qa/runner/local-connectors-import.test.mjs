import { expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// A fresh module tree prevents an earlier launcher run or module cache from hiding this defect.
test('bug #1027: local connector helpers load without a generated release pin', async () => {
  const root = mkdtempSync(join(tmpdir(), 'local-connectors-import-'));
  try {
    mkdirSync(join(root, 'lib'));
    for (const file of ['lib/local-connectors.mjs', 'release-pin.mjs']) {
      copyFileSync(new URL('../' + file, import.meta.url), join(root, file));
    }
    const script = `
      const { sourceUrl, quotedSourceUrls } = await import(${JSON.stringify(pathToFileURL(join(root, 'lib/local-connectors.mjs')).href)});
      if (sourceUrl(7, 'chapter.md', 'explicit') !== 'https://github.com/MikeBild/subkit/blob/explicit/chapter.md#L7') throw Error('explicit citation');
      try { sourceUrl(7); throw Error('missing pin accepted'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    `;
    const run = async (code) => {
      const child = Bun.spawn([process.execPath, '--eval', code], { stdout: 'pipe', stderr: 'pipe' });
      const error = await new Response(child.stderr).text();
      expect({ exit: await child.exited, error }).toEqual({ exit: 0, error: '' });
    };
    await run(script);
    mkdirSync(join(root, 'coverage'));
    writeFileSync(join(root, 'coverage/release-pin.json'), JSON.stringify({ tag: 'v1.0.0', commit: 'pinned' }));
    await run(`
      const { sourceUrl } = await import(${JSON.stringify(pathToFileURL(join(root, 'lib/local-connectors.mjs')).href)});
      if (sourceUrl(7, 'chapter.md') !== 'https://github.com/MikeBild/subkit/blob/pinned/chapter.md#L7') throw Error('pinned citation');
    `);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
