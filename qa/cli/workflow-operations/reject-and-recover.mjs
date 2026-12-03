import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

export async function runRejections({ admin, boot, base, check, cli, digest, executionId, http, root, transform, workflow }) {
  async function file(row, bytes, name) {
    writeFileSync(name, bytes);
    const uploaded = await cli(row, ['files', 'upload', name, '--json']);
    assert.equal(uploaded.exit, 0);
    const { id } = JSON.parse(uploaded.stdout);
    const reply = await fetch(base + '/v1/files/' + id + '/content', {
      headers: { authorization: 'Bearer ' + admin }, signal: AbortSignal.timeout(15000),
    });
    assert.equal(reply.status, 200);
    assert.equal(digest(Buffer.from(await reply.arrayBuffer())), digest(bytes));
    return id;
  }

  await check('cli-category-rename-needs-write-for-affected-intake',
    'A scoped curator can rename an ordinary category, but a mixed category with protected intake is denied and the workflow and intake record stay in place.',
    async (row, observed) => {
      const key = (await http(row, '/v1/identity/api-keys', 201, {
        owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic category curator',
        scopes: ['workflow:read', 'workflow:write', 'intake:read', 'connector:write', 'knowledge:write', 'skill:write', 'file:write'],
      })).plaintext_key;
      const create = async category => (await http(row, '/v1/workflows/drafts', 201, {
        category, definition: { name: category, slug: category, steps: [transform('step', category)] },
      })).workflow_id;
      const ordinary = await create('work-only');
      const mixed = await create('contains-intake');
      const intake = await http(row, '/v1/intake/items', 201, {
        category: 'contains-intake', client_request_id: randomUUID(), title: 'Synthetic intake',
        source_url: 'https://example.test/intake', captured_at: new Date().toISOString(),
        body: 'Synthetic categorization fixture.',
      });
      const rename = (from, to, credential) => cli(row, ['categories', 'rename', from, to, '--json'], credential);
      const categories = async () => (await http(row, '/v1/categories')).categories.map(item =>
        ({ name: item.category, workflow: item.counts.workflow, intake: item.counts.intake }));
      observed.before = (await categories()).filter(item => item.name === 'contains-intake');
      const control = await rename('work-only', 'work-renamed', key);
      const refused = await rename('contains-intake', 'unauthorized-rename', key);
      observed.controlExit = control.exit;
      observed.rejectedExit = refused.exit;
      observed.rejection = (refused.stdout + refused.stderr).trim().slice(0, 500);
      observed.controlCategory = (await http(row, '/v1/workflows/' + ordinary)).category;
      observed.mixedCategory = (await http(row, '/v1/workflows/' + mixed)).category;
      observed.intakeCategory = (await http(row, '/v1/intake/items/' + intake.id)).category;
      const after = await categories();
      observed.after = after.filter(item => item.name === 'contains-intake');
      observed.targetAbsent = !after.some(item => item.name === 'unauthorized-rename');
      assert.equal(observed.controlExit, 0);
      assert.equal(observed.controlCategory, 'work-renamed');
      assert.notEqual(observed.rejectedExit, 0);
      assert.equal(observed.mixedCategory, 'contains-intake');
      assert.equal(observed.intakeCategory, 'contains-intake');
      assert.deepEqual(observed.after, observed.before);
      assert.ok(observed.targetAbsent);
    });

  await check('cli-download-binary-to-slow-pipeline-without-corruption',
    'On stdout, a slower downstream consumer receives the whole binary document without CLI progress text.',
    async (row, observed) => {
      const bytes = Buffer.alloc(4 * 1024 * 1024 + 17);
      for (let index = 0; index < bytes.length; index++) bytes[index] = (index * 13 + (index >>> 8)) & 255;
      const id = await file(row, bytes, 'warehouse-packet.bin');
      const args = ['files', 'download', id, '--output', '-'];
      const process = spawn(globalThis.process.env.QA_FIRST_CLI, args, {
        env: { PATH: globalThis.process.env.PATH, HOME: globalThis.process.env.QA_FIRST_CLI_HOME,
          SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: admin, NO_UPDATE_CHECK: '1', NO_COLOR: '1' },
        stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000,
      });
      const hash = createHash('sha256');
      let size = 0;
      let stderr = '';
      process.stderr.setEncoding('utf8').on('data', text => { stderr += text; });
      const exit = new Promise((resolve, reject) => {
        process.once('error', reject);
        process.once('close', (code, signal) => resolve({ code, signal }));
      });
      for await (const chunk of process.stdout) {
        hash.update(chunk);
        size += chunk.length;
        await delay(15);
      }
      observed.exit = await exit;
      observed.received = { bytes: size, sha256: hash.digest('hex') };
      observed.expected = { bytes: bytes.length, sha256: digest(bytes) };
      row.cli.push({ args, exit: observed.exit, stderr: stderr.slice(0, 700) });
      assert.deepEqual(observed.exit, { code: 0, signal: null });
      assert.deepEqual(observed.received, observed.expected);
    });

  await check('cli-download-invalid-destination-reports-recoverable-error',
    'An invalid local destination fails as a normal file error and a valid retry saves the exact bytes without changing the server object.',
    async (row, observed) => {
      const bytes = Buffer.from('Synthetic warehouse receipt Å 2026\n');
      const id = await file(row, bytes, 'receipt-source.txt');
      const path = '/v1/files/' + id;
      const before = await http(row, path);
      const invalid = 'nonexistent-parent/receipt.txt';
      const refused = await cli(row, ['files', 'download', id, '--output', invalid]);
      observed.refusal = { exit: refused.exit, stdout: refused.stdout.slice(0, 500), stderr: refused.stderr.replaceAll(process.cwd(), '[fixture]').slice(0, 1200),
        destinationExists: existsSync(invalid) };
      const recovered = 'retrieved-receipt.txt';
      const retry = await cli(row, ['files', 'download', id, '--output', recovered]);
      const after = await http(row, path);
      observed.retryExit = retry.exit;
      observed.retrySha256 = existsSync(recovered) ? digest(readFileSync(recovered)) : null;
      observed.originUnchanged = JSON.stringify(before) === JSON.stringify(after);
      assert.notEqual(refused.exit, 0);
      assert.match(refused.stderr, /ENOENT|no such|not found/i);
      assert.ok(!observed.refusal.destinationExists);
      assert.equal(observed.retryExit, 0);
      assert.equal(observed.retrySha256, digest(bytes));
      assert.ok(observed.originUnchanged);
      assert.doesNotMatch(refused.stderr, /at emitError|Bun v[0-9]/, 'Destination failure escaped the CLI error handler');
    });

  await check('cli-abort-terminal-run-preserves-final-output',
    'A cancellation arriving after successful completion cannot overwrite the persisted result or terminal state.',
    async (row, observed) => {
      const report = '### Final dispatch\n\nReceipt accepted.';
      const id = await workflow(row, 'dont-abort-final-dispatch', [transform('report', 'complete')],
        undefined, undefined, { output_transform: '{"result_markdown": ' + JSON.stringify(report) + '}' });
      const start = await cli(row, ['workflows', 'run', id]);
      assert.equal(start.exit, 0);
      const run = executionId(start);
      const path = root + '/' + run;
      const before = await http(row, path);
      assert.equal(before.status, 'succeeded');
      assert.equal(before.result_markdown, report);
      const stop = await cli(row, ['executions', 'abort', run]);
      observed.refusal = { exit: stop.exit, output: stop.stdout + stop.stderr };
      const after = await http(row, path);
      observed.before = { status: before.status, report: before.result_markdown, finished: before.finished_at };
      observed.after = { status: after.status, report: after.result_markdown, finished: after.finished_at };
      assert.deepEqual(observed.after, observed.before);
      assert.doesNotMatch(observed.refusal.output.trim(), /^aborted$/i, 'CLI must not report a successful abort for the completed run');
    });
}
