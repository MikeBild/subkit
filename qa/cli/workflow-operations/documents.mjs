import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

// Uploads through the CLI and rereads the stored bytes over independent HTTP.
export async function uploadVerified({ admin, base, cli, digest }, row, bytes, name) {
  writeFileSync(name, bytes);
  const uploaded = await cli(row, ['files', 'upload', name, '--json']);
  assert.equal(uploaded.exit, 0, 'CLI upload of ' + name + ' failed');
  const { id } = JSON.parse(uploaded.stdout);
  const reply = await fetch(base + '/v1/files/' + id + '/content', {
    headers: { authorization: 'Bearer ' + admin }, signal: AbortSignal.timeout(15000),
  });
  assert.equal(reply.status, 200);
  assert.equal(digest(Buffer.from(await reply.arrayBuffer())), digest(bytes));
  return id;
}

export async function runPairedDocuments({ calls, check, cli, digest, executionId, http, outbound, root, workflow }) {
  await check('cli-deliver-two-distinct-named-documents-in-one-run',
    'The repeatable option keeps the purchase order and its matching receipt in distinct input slots for one saved workflow.',
    async (row, observed) => {
      const order = Buffer.from([0x00, 0x14, 0x49, 0x1a, 0xff]);
      const receipt = Buffer.from([0x09, 0x15, 0x4a, 0x1b, 0x00]);
      writeFileSync('order-document.bin', order);
      writeFileSync('receipt-document.bin', receipt);
      const inputSchema = { type: 'object', properties: { order: { type: 'object' }, receipt: { type: 'object' } },
        required: ['order', 'receipt'] };
      const id = await workflow(row, 'match-order-and-receipt', [
        outbound('deliver', '/paired-intake', 'POST', { multipart: [
          { name: 'order', file: '${input.order}' }, { name: 'receipt', file: '${input.receipt}' },
        ] }),
      ], inputSchema);
      const run = await cli(row, ['workflows', 'run', id, '--input-file', 'order=order-document.bin',
        '--input-file', 'receipt=receipt-document.bin']);
      observed.exit = run.exit;
      observed.expected = { order: digest(order), receipt: digest(receipt) };
      observed.receiver = calls.filter(call => call.path === '/paired-intake');
      const history = (await http(row, root + '?limit=100')).items.filter(item => item.workflow_id === id);
      observed.saved = history.map(item => ({ id: item.id, status: item.status }));
      if (run.exit !== 0) {
        observed.failure = run.stderr.trim();
        const reverse = await cli(row, ['workflows', 'run', id, '--input-file', 'receipt=receipt-document.bin',
          '--input-file', 'order=order-document.bin']);
        observed.reverse = { exit: reverse.exit, error: reverse.stderr.trim() };
        observed.beforeHttpControl = (await http(row, root + '?limit=100')).items.filter(item => item.workflow_id === id).length;
        const upload = async name => {
          const result = await cli(row, ['files', 'upload', name, '--json']);
          assert.equal(result.exit, 0);
          return { $file: JSON.parse(result.stdout).id };
        };
        const control = await http(row, root, 200, { source: 'saved', workflow_id: id,
          input: { order: await upload('order-document.bin'), receipt: await upload('receipt-document.bin') } });
        const readback = await http(row, root + '/' + control.execution_id);
        observed.httpControl = { status: readback.status, receiver: calls.filter(call => call.path === '/paired-intake') };
        assert.equal(control.status, 'succeeded');
        assert.deepEqual(observed.httpControl.receiver, [{ path: '/paired-intake', parts: observed.expected }]);
      }
      assert.equal(run.exit, 0, 'A repeatable CLI input rejected a valid two-document run');
      const detail = await http(row, root + '/' + executionId(run));
      observed.distinct = detail.input?.order?.$file !== detail.input?.receipt?.$file;
      assert.equal(detail.status, 'succeeded');
      assert.ok(observed.distinct, 'Both named inputs resolved to the same stored file');
      assert.deepEqual(observed.saved, [{ id: detail.id, status: 'succeeded' }]);
      assert.deepEqual(observed.receiver, [{ path: '/paired-intake', parts: observed.expected }]);
    });
}

export async function runSlowPipelineDownload(ports) {
  const { check, digest, launch } = ports;
  await check('cli-download-binary-to-slow-pipeline-without-corruption',
    'On stdout, a slower downstream consumer receives the whole binary document without CLI progress text.',
    async (row, observed) => {
      const bytes = Buffer.alloc(4 * 1024 * 1024 + 17);
      for (let index = 0; index < bytes.length; index++) bytes[index] = (index * 13 + (index >>> 8)) & 255;
      const id = await uploadVerified(ports, row, bytes, 'warehouse-packet.bin');
      const args = ['files', 'download', id, '--output', '-'];
      const child = launch(args);
      const hash = createHash('sha256');
      let size = 0;
      let stderr = '';
      child.stderr.setEncoding('utf8').on('data', text => { stderr += text; });
      const exit = new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code, signal) => resolve({ code, signal }));
      });
      for await (const chunk of child.stdout) {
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
}

export async function runInvalidDestinationDownload(ports) {
  const { check, cli, digest, http } = ports;
  await check('cli-download-invalid-destination-reports-recoverable-error',
    'An invalid local destination fails as a normal file error and a valid retry saves the exact bytes without changing the server object.',
    async (row, observed) => {
      const bytes = Buffer.from('Synthetic warehouse receipt Å 2026\n');
      const id = await uploadVerified(ports, row, bytes, 'receipt-source.txt');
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
}
